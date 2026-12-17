#!/usr/bin/env node
/** Compare recorded read-only observations to exactly one locally available Git registry commit. */
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  openSync,
  closeSync,
  readFileSync,
  fstatSync,
  constants,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
export { compareAcceptanceManifests } from "./compare-acceptance-manifests.mjs";
const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const require = createRequire(
  path.join(ROOT, "packages/protocol/package.json"),
);
const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
export const UNKNOWN_HISTORICAL_DATE = "unknown-historical-date";
const ISO_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function parseIsoTimestamp(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !ISO_TIMESTAMP.test(value) || !Number.isFinite(Date.parse(value)))
    throw new Error(`${label} must be a valid ISO-8601 timestamp`);
  return value;
}

function resolveObservationProvenance(live, options = {}) {
  const rawManifestTime =
    live.fixtureGeneratedAt ?? live.manifestGeneratedAt ?? live.generatedAt;
  const recordedFixtureGeneratedAt =
    rawManifestTime === UNKNOWN_HISTORICAL_DATE
      ? UNKNOWN_HISTORICAL_DATE
      : (parseIsoTimestamp(rawManifestTime, "snapshot fixture generation time") ??
        UNKNOWN_HISTORICAL_DATE);

  const snapshotReadTime = parseIsoTimestamp(
    live.lastReadAt ?? live.observedAt ?? live.checkedAt ?? live.observation?.checkedAt,
    "snapshot last read time",
  );
  const overrideReadTime = parseIsoTimestamp(options.lastReadAt, "lastReadAt option");
  const lastReadAt = overrideReadTime ?? snapshotReadTime ?? new Date().toISOString();

  return {
    recordedFixtureGeneratedAt,
    lastReadAt,
    manifestTimeStatus:
      recordedFixtureGeneratedAt === UNKNOWN_HISTORICAL_DATE
        ? UNKNOWN_HISTORICAL_DATE
        : "recorded",
    liveReadTimeStatus: snapshotReadTime ? "snapshot-recorded" : "verified-at-read",
  };
}
export async function loadRegistry(revision, root = ROOT) {
  if (typeof revision !== "string" || !/^git:[a-f0-9]{40}$/.test(revision))
    throw new Error("--revision requires git:<full 40-character commit SHA>");
  const git = (args, maxBuffer = 1048576) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: 10000,
      maxBuffer,
      stdio: ["ignore", "pipe", "ignore"],
    });
  const commit = git([
    "rev-parse",
    "--verify",
    `${revision.slice(4)}^{commit}`,
  ]).trim();
  if (commit !== revision.slice(4))
    throw new Error("selected registry commit did not resolve exactly");
  const entries = git([
    "ls-tree",
    "-rz",
    "--full-tree",
    commit,
    "--",
    "packages/protocol/src",
  ])
    .split("\0")
    .filter(Boolean);
  if (!entries.length || entries.length > 256)
    throw new Error("selected source tree is missing or exceeds 256 files");
  const directory = mkdtempSync(path.join(tmpdir(), "hyperion-registry-"));
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  try {
    const ts = require("typescript");
    const digest = createHash("sha256");
    writeFileSync(path.join(directory, "package.json"), '{"type":"module"}\n');
    for (const entry of entries) {
      const match =
        /^100644 blob ([a-f0-9]{40})\t(packages\/protocol\/src\/[A-Za-z0-9_./-]+\.ts)$/.exec(
          entry,
        );
      if (!match || match[2].split("/").includes(".."))
        throw new Error(
          "selected registry source contains unsupported file modes or paths",
        );
      const filename = match[2];
      const source = git(["show", `${commit}:${filename}`], 524288);
      digest.update(filename).update("\0").update(source).update("\0");
      const output = path.join(
        directory,
        filename.slice("packages/protocol/src/".length).replace(/\.ts$/, ".js"),
      );
      mkdirSync(path.dirname(output), { recursive: true });
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
        reportDiagnostics: true,
      });
      if (
        transpiled.diagnostics?.some(
          (d) => d.category === ts.DiagnosticCategory.Error,
        )
      )
        throw new Error(`selected source cannot compile: ${filename}`);
      writeFileSync(output, transpiled.outputText);
    }
    const registry = await import(
      pathToFileURL(path.join(directory, "registry/index.js")).href
    );
    for (const name of [
      "chainByKey",
      "assetsOn",
      "railContracts",
      "assetIdentity",
      "assetIdentityKey",
    ])
      if (typeof registry[name] !== "function")
        throw new Error(`selected registry does not expose ${name}`);
    return { registry, commit, sourceSha256: digest.digest("hex"), cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}
function same(left, right) {
  if (typeof left !== typeof right) return false;
  if (
    typeof left === "string" &&
    /^0x[a-f0-9]{40}$/i.test(left) &&
    /^0x[a-f0-9]{40}$/i.test(right)
  )
    return left.toLowerCase() === right.toLowerCase();
  return left === right;
}
function resolveDeploymentStatus(live) {
  const lifecycleStatus =
    typeof live.lifecycle?.status === "string"
      ? live.lifecycle.status.trim().toLowerCase()
      : null;
  const activationStatus =
    typeof live.activation?.status === "string"
      ? live.activation.status.trim().toLowerCase()
      : null;
  const explicitStatus =
    typeof live.status === "string" ? live.status.trim().toLowerCase() : null;
  const status = lifecycleStatus ?? activationStatus ?? explicitStatus;
  if (live.disabled === true || live.active === false) {
    return {
      active: false,
      status: status && status !== "active" ? status : "disabled",
    };
  }
  if (status && status !== "active") {
    return { active: false, status };
  }
  return { active: true, status: "active" };
}
export function compareRegistry(live, network, selected) {
  if (!plain(live) || live.network !== network)
    throw new Error("snapshot must name the selected network");
  const observationProvenance = resolveObservationProvenance(live, options);
  const { registry, commit, sourceSha256 } = selected;
  const chain = registry.chainByKey(network);
  if (!chain) throw new Error(`unknown selected registry chain ${network}`);
  const deployment = resolveDeploymentStatus(live);
  const results = [];
  const compare = (field, observed, expected, provenance) => {
    if (expected === null || expected === undefined) return;
    const unavailable =
      observed === undefined ||
      observed === null ||
      (plain(observed) && observed.status === "unavailable");
    results.push({
      field,
      state: unavailable
        ? "unknown"
        : same(observed, expected)
          ? provenance.confirmed
            ? "verified"
            : "inferred"
          : "drift",
      live: unavailable ? null : observed,
      expected,
      provenance,
    });
  };
  const chainSource = {
    confirmed: true,
    source: "selected protocol chain registry",
  };
  compare(
    "network.passphrase",
    live.networkPassphrase,
    chain.networkPassphrase,
    chainSource,
  );
  compare("network.axelarName", live.axelarName, chain.axelarName, chainSource);
  compare("network.cctpDomain", live.cctpDomain, chain.cctpDomain, chainSource);
  if (live.tokens !== undefined && !Array.isArray(live.tokens))
    throw new Error(
      "snapshot tokens must be an array with explicit asset identity fields",
    );
  const seen = new Set();
  for (const asset of registry.assetsOn(network)) {
    const identity = registry.assetIdentity(asset);
    const identityKey = registry.assetIdentityKey(identity);
    if (seen.has(identityKey))
      throw new Error("selected registry contains duplicate asset identities");
    seen.add(identityKey);
    const matches = (live.tokens ?? []).filter(
      (entry) =>
        plain(entry) &&
        Object.keys(identity).every((field) =>
          same(entry[field], identity[field]),
        ),
    );
    if (matches.length > 1)
      throw new Error(`snapshot has ambiguous token identity ${identityKey}`);
    const actual = matches[0];
    const provenance = { confirmed: asset.confirmed, source: asset.source };
    const prefix = `token.${identityKey}`;
    compare(`${prefix}.decimals`, actual?.decimals, asset.decimals, provenance);
    compare(`${prefix}.symbol`, actual?.symbol, asset.symbol, provenance);
    if (asset.family === "stellar") {
      compare(`${prefix}.code`, actual?.code, asset.code, provenance);
      compare(`${prefix}.issuer`, actual?.issuer, asset.issuer, provenance);
      compare(`${prefix}.sacId`, actual?.sacId, asset.sacId, provenance);
    } else
      compare(`${prefix}.address`, actual?.address, asset.address, provenance);
  }
  const rails = registry.railContracts(network);
  if (rails) {
    const provenance = { confirmed: rails.confirmed, source: rails.source };
    for (const [family, values] of [
      ["axelar-its", rails.axelar],
      ["cctp", rails.cctp],
    ]) {
      if (!values) continue;
      for (const [field, expected] of Object.entries(values))
        compare(
          `provider.${family}.${field}`,
          live.providers?.[family]?.[field],
          expected,
          provenance,
        );
    }
  }
  const states = ["verified", "inferred", "unknown", "drift"];
  const identityConsistent =
    results.length > 0 && results.every((r) => r.state === "verified");
  const runtimeReady = deployment.active && identityConsistent;
  return {
    registryRevision: `git:${commit}`,
    registrySourceSha256: sourceSha256,
    evidenceOrigin: "recorded-read-only-observations",
    observationProvenance,
    network,
    deploymentStatus: deployment.status,
    active: deployment.active,
    identityConsistent,
    runtimeReady,
    results,
    counts: Object.fromEntries(
      states.map((state) => [
        state,
        results.filter((r) => r.state === state).length,
      ]),
    ),
    healthy: runtimeReady,
  };
}
export function formatVerificationDiff(
  reports,
  { maxFieldsPerNetwork = 20, maxNetworks = 20 } = {},
) {
  const list = Array.isArray(reports) ? reports : [reports];
  const grouped = new Map();
  const skippedUnchangedNetworks = [];
  for (const report of list) {
    if (!plain(report) || typeof report.network !== "string") {
      throw new Error("verification report must include a network identity");
    }
    const changedFields = (report.results ?? [])
      .filter((r) => r.state !== "verified")
      .map((r) => ({ field: r.field, state: r.state }));
    const isUnchanged =
      changedFields.length === 0 && report.active !== false;
    if (isUnchanged) {
      if (!skippedUnchangedNetworks.includes(report.network)) {
        skippedUnchangedNetworks.push(report.network);
      }
      continue;
    }
    const existing = grouped.get(report.network) ?? {
      network: report.network,
      registryRevision: report.registryRevision ?? null,
      registrySourceSha256: report.registrySourceSha256 ?? null,
      deploymentStatus: report.deploymentStatus ?? "active",
      active: report.active !== false,
      identityConsistent: Boolean(report.identityConsistent),
      runtimeReady: Boolean(report.runtimeReady),
      healthy: Boolean(report.healthy),
      counts: report.counts ?? {},
      changedFields: [],
    };
    const seenFields = new Set(
      existing.changedFields.map((entry) => `${entry.field}\0${entry.state}`),
    );
    for (const entry of changedFields) {
      const key = `${entry.field}\0${entry.state}`;
      if (!seenFields.has(key)) {
        seenFields.add(key);
        existing.changedFields.push(entry);
      }
    }
    grouped.set(report.network, existing);
  }
  skippedUnchangedNetworks.sort();
  const networkEntries = [...grouped.values()].sort((a, b) =>
    a.network < b.network ? -1 : a.network > b.network ? 1 : 0,
  );
  const lines = ["### Registry verification diff"];
  if (networkEntries.length === 0) {
    lines.push(
      `No changed fields (${skippedUnchangedNetworks.length} unchanged record(s) skipped).`,
    );
  } else {
    const shownNetworks = networkEntries.slice(0, maxNetworks);
    for (const entry of shownNetworks) {
      const statusLabel = entry.active
        ? `${entry.changedFields.length} changed field(s)`
        : `inactive (${entry.deploymentStatus}), ${entry.changedFields.length} changed field(s)`;
      lines.push(`- **${entry.network}**: ${statusLabel}`);
      const shownFields = entry.changedFields.slice(0, maxFieldsPerNetwork);
      for (const item of shownFields) {
        lines.push(`  - \`${item.field}\` (${item.state})`);
      }
      const omitted = entry.changedFields.length - shownFields.length;
      if (omitted > 0) {
        lines.push(`  - ... and ${omitted} more changed field(s)`);
      }
    }
    const omittedNetworks = networkEntries.length - shownNetworks.length;
    if (omittedNetworks > 0) {
      lines.push(`- ... and ${omittedNetworks} more network(s)`);
    }
    if (skippedUnchangedNetworks.length > 0) {
      lines.push(
        `Skipped ${skippedUnchangedNetworks.length} unchanged network record(s).`,
      );
    }
  }
  return {
    summary: `${lines.join("\n")}\n`,
    json: {
      schemaVersion: 1,
      skippedUnchangedNetworks,
      networks: Object.fromEntries(
        networkEntries.map((entry) => [
          entry.network,
          {
            registryRevision: entry.registryRevision,
            registrySourceSha256: entry.registrySourceSha256,
            deploymentStatus: entry.deploymentStatus,
            active: entry.active,
            identityConsistent: entry.identityConsistent,
            runtimeReady: entry.runtimeReady,
            healthy: entry.healthy,
            counts: entry.counts,
            changedFields: entry.changedFields,
          },
        ]),
      ),
    },
  };
}
export async function verifyNetworks(
  networks,
  readSnapshotForNetwork,
  selected,
  options = {},
) {
  if (!Array.isArray(networks) || networks.length === 0)
    throw new Error("verifyNetworks requires a non-empty list of networks");
  if (new Set(networks).size !== networks.length)
    throw new Error("verifyNetworks requires unique network keys");
  if (typeof readSnapshotForNetwork !== "function")
    throw new Error("verifyNetworks requires a readSnapshotForNetwork reader");

  const signal = options.signal;
  const reports = new Map();
  let interrupted = false;
  let cancelReason = null;

  for (const network of networks) {
    if (signal?.aborted) {
      interrupted = true;
      cancelReason =
        signal.reason instanceof Error
          ? signal.reason.message
          : String(signal.reason ?? "verification interrupted");
      break;
    }
    try {
      const live = await readSnapshotForNetwork(network, { signal });
      if (signal?.aborted) {
        interrupted = true;
        cancelReason =
          signal.reason instanceof Error
            ? signal.reason.message
            : String(signal.reason ?? "verification interrupted");
        break;
      }
      reports.set(network, compareRegistry(live, network, selected));
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") {
        interrupted = true;
        cancelReason = error?.message || "verification interrupted";
        break;
      }
      throw error;
    }
  }

  const networkResults = networks.map((network) => {
    const report = reports.get(network);
    if (!report) {
      return {
        network,
        status: "unchecked",
        checked: false,
        healthy: false,
        report: null,
      };
    }
    return {
      network,
      status: report.healthy ? "verified" : "unhealthy",
      checked: true,
      healthy: report.healthy,
      report,
    };
  });

  const checkedNetworks = networkResults
    .filter((entry) => entry.checked)
    .map((entry) => entry.network);
  const uncheckedNetworks = networkResults
    .filter((entry) => !entry.checked)
    .map((entry) => entry.network);

  return {
    registryRevision: `git:${selected.commit}`,
    registrySourceSha256: selected.sourceSha256,
    evidenceOrigin: "recorded-read-only-observations",
    interrupted,
    cancelReason,
    checkedNetworks,
    uncheckedNetworks,
    networkResults,
    healthy:
      !interrupted &&
      networkResults.length > 0 &&
      networkResults.every((entry) => entry.checked && entry.healthy),
  };
}
function readSnapshot(filename) {
  const fd = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 1048576)
      throw new Error("snapshot must be a regular file below 1MiB");
    return JSON.parse(readFileSync(fd, "utf8"));
  } finally {
    closeSync(fd);
  }
}
function parseCliArgs(args) {
  const options = {
    live: null,
    network: null,
    revision: null,
    format: "json",
    summaryOut: null,
    jsonOut: null,
  };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(
        "usage: verify-registry.mjs --live SNAPSHOT.json --network CHAIN --revision git:COMMIT [--format json|diff] [--summary-out PATH] [--json-out PATH]",
      );
    }
    if (flag === "--live") options.live = value;
    else if (flag === "--network") options.network = value;
    else if (flag === "--revision") options.revision = value;
    else if (flag === "--format") options.format = value;
    else if (flag === "--summary-out") options.summaryOut = value;
    else if (flag === "--json-out") options.jsonOut = value;
    else {
      throw new Error(`unknown argument: ${flag}`);
    }
  }
  if (!options.live || !options.network || !options.revision) {
    throw new Error(
      "usage: verify-registry.mjs --live SNAPSHOT.json --network CHAIN --revision git:COMMIT [--format json|diff] [--summary-out PATH] [--json-out PATH]",
    );
  }
  if (options.format !== "json" && options.format !== "diff") {
    throw new Error("--format must be json or diff");
  }
  return options;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let selected;
  try {
    const options = parseCliArgs(process.argv.slice(2));
    selected = await loadRegistry(options.revision);
    const report = compareRegistry(
      readSnapshot(options.live),
      options.network,
      selected,
    );
    const diff =
      options.format === "diff" || options.summaryOut || options.jsonOut
        ? formatVerificationDiff(report)
        : null;
    if (options.summaryOut) {
      writeFileSync(options.summaryOut, diff.summary, "utf8");
    }
    if (options.jsonOut) {
      writeFileSync(
        options.jsonOut,
        `${JSON.stringify(diff.json, null, 2)}\n`,
        "utf8",
      );
    }
    if (options.format === "diff") {
      process.stdout.write(diff.summary);
    } else {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    }
    if (!report.healthy) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`verify-registry: ${error.message}\n`);
    process.exitCode = 2;
  } finally {
    selected?.cleanup();
  }
}
