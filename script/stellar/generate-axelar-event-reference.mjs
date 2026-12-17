#!/usr/bin/env node
/**
 * Generates and verifies the Soroban Axelar adapter public event reference
 * from `soroban/crates/hyperion-adapter-axelar/src/events.rs`.
 *
 * Usage:
 *   node script/stellar/generate-axelar-event-reference.mjs --write
 *   node script/stellar/generate-axelar-event-reference.mjs --check
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const EXAMPLE_VALUES = {
  Address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  String: "sepolia",
  i128: "10000000",
  u64: 42,
  u32: 1,
  bool: true,
  "BytesN<32>":
    "0x1111111111111111111111111111111111111111111111111111111111111111",
  "BytesN<20>": "0x2222222222222222222222222222222222222222",
  Bytes: "0x01abababababababababababababababababababab000000000000002a",
  "Option<Bytes>":
    "0x01abababababababababababababababababababab000000000000002a",
  TokenManagerType: "LockUnlock",
  DestinationCapability: "PaidIts",
};

function exampleValueFor(fieldName, fieldType) {
  if (fieldName === "treasury") {
    return "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA";
  }
  if (fieldName === "caller" || fieldName === "recipient" || fieldName === "new") {
    return "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA";
  }
  if (fieldName === "old") {
    return "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  }
  if (fieldName === "source_chain" || fieldName === "destination_chain" || fieldName === "chain") {
    return "sepolia";
  }
  if (fieldName === "axelar_chain") {
    return "ethereum-sepolia";
  }
  if (fieldName === "message_id") {
    return "0xaaaa1111-1";
  }
  if (fieldName === "eta") {
    return 1735689600;
  }
  if (fieldName === "claim_id") {
    return 0;
  }
  return EXAMPLE_VALUES[fieldType] ?? `<${fieldType}>`;
}

/**
 * Parse `#[contractevent(...)]` structs from `events.rs`.
 *
 * @param {string} source
 * @returns {Array<object>}
 */
export function parseAxelarEventsSource(source) {
  const lines = source.split(/\r?\n/);
  const events = [];

  for (let i = 0; i < lines.length; i++) {
    const attrMatch = lines[i].match(
      /^\s*#\[contractevent\(topics\s*=\s*\[([^\]]+)\]\)\]/,
    );
    if (!attrMatch) continue;

    const staticTopics = [...attrMatch[1].matchAll(/"([^"]+)"/g)].map(
      (m) => m[1],
    );

    const docLines = [];
    for (let j = i - 1; j >= 0; j--) {
      const docMatch = lines[j].match(/^\s*\/\/\/\s?(.*)$/);
      if (!docMatch) break;
      docLines.unshift(docMatch[1].trim());
    }

    let structLineIdx = i + 1;
    while (
      structLineIdx < lines.length &&
      /^\s*#\[/.test(lines[structLineIdx])
    ) {
      structLineIdx++;
    }
    const structMatch = lines[structLineIdx]?.match(
      /^\s*pub\s+struct\s+([A-Za-z0-9_]+)\s*\{/,
    );
    if (!structMatch) continue;
    const name = structMatch[1];

    const topics = staticTopics.map((value, position) => ({
      position,
      kind: "static",
      value,
      type: "Symbol",
    }));
    const dataFields = [];

    let k = structLineIdx + 1;
    let nextIsTopic = false;
    while (k < lines.length && !/^\s*\}/.test(lines[k])) {
      const line = lines[k];
      if (/^\s*#\[topic\]/.test(line)) {
        nextIsTopic = true;
      } else {
        const fieldMatch = line.match(
          /^\s*pub\s+([A-Za-z0-9_]+)\s*:\s*([^,]+),/,
        );
        if (fieldMatch) {
          const fieldName = fieldMatch[1];
          const fieldType = fieldMatch[2].trim();
          const required = !fieldType.startsWith("Option<");
          if (nextIsTopic) {
            topics.push({
              position: topics.length,
              kind: "field",
              name: fieldName,
              type: fieldType,
              required: true,
            });
            nextIsTopic = false;
          } else {
            dataFields.push({
              name: fieldName,
              type: fieldType,
              required,
            });
          }
        }
      }
      k++;
    }

    const exampleTopics = topics.map((t) =>
      t.kind === "static" ? t.value : exampleValueFor(t.name, t.type),
    );
    const exampleData = {};
    for (const field of dataFields) {
      exampleData[field.name] = exampleValueFor(field.name, field.type);
    }

    events.push({
      name,
      summary: docLines.join(" ") || `${name} event`,
      topics,
      dataFields,
      example: {
        topics: exampleTopics,
        data: exampleData,
      },
    });
    i = k;
  }

  return events;
}

export function buildAxelarEventReference(repoRoot = ".") {
  const root = resolve(repoRoot);
  const eventsPath = join(
    root,
    "soroban",
    "crates",
    "hyperion-adapter-axelar",
    "src",
    "events.rs",
  );
  const source = readFileSync(eventsPath, "utf8");
  const events = parseAxelarEventsSource(source);

  const jsonArtifact = {
    schemaVersion: 1,
    generatedFrom: "soroban/crates/hyperion-adapter-axelar/src/events.rs",
    topicCeiling: 4,
    events,
  };

  const mdLines = [
    "# Soroban Axelar Adapter Event Reference",
    "",
    "Generated from `soroban/crates/hyperion-adapter-axelar/src/events.rs`. Do not edit by hand; regenerate with:",
    "",
    "```sh",
    "node script/stellar/generate-axelar-event-reference.mjs --write",
    "```",
    "",
    "Soroban limits contract events to 4 topics (`topic[0]`..`topic[3]`). Every event from `hyperion-adapter-axelar` places `\"hyperion\"` at `topic[0]` and a rail-scoped event family tag at `topic[1]`.",
    "",
    "## Summary Table",
    "",
    "| Event | topic[0] | topic[1] | topic[2] | topic[3] | Required Data Fields |",
    "| --- | --- | --- | --- | --- | --- |",
  ];

  for (const ev of events) {
    const t = (idx) => {
      const entry = ev.topics[idx];
      if (!entry) return "—";
      return entry.kind === "static"
        ? `\`"${entry.value}"\``
        : `\`${entry.name}: ${entry.type}\``;
    };
    const reqFields = ev.dataFields
      .filter((f) => f.required)
      .map((f) => `\`${f.name}\``)
      .join(", ");
    mdLines.push(
      `| \`${ev.name}\` | ${t(0)} | ${t(1)} | ${t(2)} | ${t(3)} | ${reqFields || "—"} |`,
    );
  }

  mdLines.push("", "## Example Payloads", "");
  for (const ev of events) {
    mdLines.push(`### \`${ev.name}\``, "", ev.summary, "");
    mdLines.push("**Numbered topics:**");
    for (const topic of ev.topics) {
      if (topic.kind === "static") {
        mdLines.push(`- \`topic[${topic.position}]\`: \`"${topic.value}"\` (${topic.type})`);
      } else {
        mdLines.push(`- \`topic[${topic.position}]\`: \`${topic.name}\` (\`${topic.type}\`, required)`);
      }
    }
    mdLines.push("", "**Data fields:**");
    if (ev.dataFields.length === 0) {
      mdLines.push("- *(none)*");
    } else {
      for (const field of ev.dataFields) {
        mdLines.push(
          `- \`${field.name}\` (\`${field.type}\`, ${field.required ? "required" : "optional"})`,
        );
      }
    }
    mdLines.push(
      "",
      "```json",
      JSON.stringify(ev.example, null, 2),
      "```",
      "",
    );
  }

  return {
    jsonText: `${JSON.stringify(jsonArtifact, null, 2)}\n`,
    markdownText: `${mdLines.join("\n").trimEnd()}\n`,
    artifact: jsonArtifact,
  };
}

function runCli(argv = process.argv.slice(2)) {
  const mode = argv[0];
  if (mode !== "--write" && mode !== "--check") {
    console.error(
      "Usage: node script/stellar/generate-axelar-event-reference.mjs <--write|--check>",
    );
    process.exitCode = 1;
    return;
  }

  const root = resolve(".");
  const jsonPath = join(root, "testdata", "axelar-adapter-events-v1.json");
  const mdPath = join(root, "docs", "AXELAR_EVENT_REFERENCE.md");
  const { jsonText, markdownText } = buildAxelarEventReference(root);

  if (mode === "--write") {
    writeFileSync(jsonPath, jsonText, "utf8");
    writeFileSync(mdPath, markdownText, "utf8");
    console.log("Wrote testdata/axelar-adapter-events-v1.json and docs/AXELAR_EVENT_REFERENCE.md");
    return;
  }

  const currentJson = readFileSync(jsonPath, "utf8");
  const currentMd = readFileSync(mdPath, "utf8");
  if (currentJson !== jsonText || currentMd !== markdownText) {
    console.error(
      "Axelar event reference is out of date. Run: node script/stellar/generate-axelar-event-reference.mjs --write",
    );
    process.exitCode = 1;
  } else {
    console.log("Axelar event reference matches soroban/crates/hyperion-adapter-axelar/src/events.rs");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
