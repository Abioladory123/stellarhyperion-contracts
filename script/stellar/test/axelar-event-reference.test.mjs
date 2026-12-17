import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import { buildAxelarEventReference } from "../generate-axelar-event-reference.mjs";

test("pinned Axelar adapter event reference matches current events.rs artifact", () => {
  const root = resolve(".");
  const { jsonText, markdownText, artifact } = buildAxelarEventReference(root);

  const pinnedJson = readFileSync(
    join(root, "testdata", "axelar-adapter-events-v1.json"),
    "utf8",
  );
  const pinnedMd = readFileSync(
    join(root, "docs", "AXELAR_EVENT_REFERENCE.md"),
    "utf8",
  );

  assert.equal(pinnedJson, jsonText);
  assert.equal(pinnedMd, markdownText);
  assert.equal(artifact.events.length, 13);
});

test("every Axelar adapter event has numbered topic positions within Soroban ceiling and required field examples", () => {
  const root = resolve(".");
  const { artifact } = buildAxelarEventReference(root);

  for (const ev of artifact.events) {
    assert.ok(ev.topics.length >= 2, `${ev.name} must have at least 2 topics`);
    assert.ok(
      ev.topics.length <= artifact.topicCeiling,
      `${ev.name} exceeds Soroban 4-topic ceiling`,
    );
    assert.equal(ev.topics[0].position, 0);
    assert.equal(ev.topics[0].value, "hyperion");
    assert.equal(ev.topics[1].position, 1);

    ev.topics.forEach((topic, idx) => {
      assert.equal(topic.position, idx);
    });

    assert.equal(ev.example.topics.length, ev.topics.length);
    for (const field of ev.dataFields) {
      assert.ok(
        Object.hasOwn(ev.example.data, field.name),
        `${ev.name} example missing data field ${field.name}`,
      );
    }
  }

  const dispatched = artifact.events.find((e) => e.name === "Dispatched");
  assert.equal(dispatched.topics[1].value, "axl_out");
  assert.equal(dispatched.topics[2].name, "token");
  assert.equal(dispatched.topics[3].name, "destination_chain");
});
