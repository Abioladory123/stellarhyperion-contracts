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
export const STATUS_CODES = Object.freeze({
  VERIFIED: "VERIFIED",
  INFERRED: "INFERRED",
  DRIFT: "DRIFT",
  MISSING: "MISSING",
  UNREACHABLE: "UNREACHABLE",
});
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
    const registryFiles = [];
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
      if (filename.startsWith("packages/protocol/src/registry/")) {
        registryFiles.push(filename);
      }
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
    return {
      registry,
      commit,
      sourceSha256: digest.digest("hex"),
      registryFiles: registryFiles.sort(),
      cleanup,
    };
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
    const isUnreachable =
      plain(observed) &&
      (observed.status === "unavailable" || observed.status === "unreachable");
    const isAbsent = observed === undefined || observed === null;
    const unavailable = isUnreachable || isAbsent;
    const state = unavailable
      ? "unknown"
      : same(observed, expected)
        ? provenance.confirmed
          ? "verified"
          : "inferred"
        : "drift";
    const statusCode = isUnreachable
      ? STATUS_CODES.UNREACHABLE
      : isAbsent
        ? STATUS_CODES.MISSING
        : state === "verified"
          ? STATUS_CODES.VERIFIED
          : state === "inferred"
            ? STATUS_CODES.INFERRED
            : STATUS_CODES.DRIFT;
    results.push({
      field,
      state,
      statusCode,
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
  const codes = Object.values(STATUS_CODES);
  return {
    registryRevision: `git:${commit}`,
    registrySourceSha256: sourceSha256,
    evidenceOrigin: "recorded-read-only-observations",
    readOnly: true,
    signerInitialized: false,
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
    statusCounts: Object.fromEntries(
      codes.map((code) => [
        code,
        results.filter((r) => r.statusCode === code).length,
      ]),
    ),
    healthy: results.length > 0 && results.every((r) => r.state === "verified"),
  };
}
function readJsonFile(filename, label = "snapshot") {
  const fd = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 1048576)
      throw new Error(`${label} must be a regular file below 1MiB`);
    return JSON.parse(readFileSync(fd, "utf8"));
  } finally {
    closeSync(fd);
  }
}

/** Build a deterministic offline dependency map of registry files, artifact IDs and RPC read stages. */
export function buildDependencyGraph(network, selected, options = {}) {
  const { registry, commit, sourceSha256, registryFiles = [] } = selected;
  const chain = registry.chainByKey(network);
  if (!chain) throw new Error(`unknown selected registry chain ${network}`);

  const sortedFiles = [...registryFiles].sort();
  const artifactSet = new Set([`network:${network}`]);
  const edges = [];

  for (const file of sortedFiles) {
    edges.push({ from: file, to: `network:${network}`, kind: "consults" });
  }

  const assets = [...registry.assetsOn(network)].sort((a, b) =>
    registry
      .assetIdentityKey(registry.assetIdentity(a))
      .localeCompare(registry.assetIdentityKey(registry.assetIdentity(b))),
  );
  for (const asset of assets) {
    const idKey = registry.assetIdentityKey(registry.assetIdentity(asset));
    const tokenNode = `token:${idKey}`;
    artifactSet.add(tokenNode);
    edges.push({
      from: "packages/protocol/src/registry/assets.ts",
      to: tokenNode,
      kind: "consults",
    });
    if (asset.sacId) {
      const sacNode = `contract:${asset.sacId}`;
      artifactSet.add(sacNode);
      edges.push({ from: tokenNode, to: sacNode, kind: "verifies" });
      edges.push({
        from: sacNode,
        to: "rpc:simulateTransaction:token-configs",
        kind: "feeds",
      });
    }
  }

  const rails = registry.railContracts(network);
  if (rails) {
    for (const [family, values] of [
      ["axelar-its", rails.axelar],
      ["cctp", rails.cctp],
    ]) {
      if (!values) continue;
      for (const field of Object.keys(values).sort()) {
        const val = values[field];
        if (val === null || val === undefined) continue;
        const providerNode = `provider:${family}.${field}:${val}`;
        artifactSet.add(providerNode);
        edges.push({
          from: "packages/protocol/src/registry/contracts.ts",
          to: providerNode,
          kind: "consults",
        });
        edges.push({
          from: providerNode,
          to: "rpc:simulateTransaction:rail-adapters",
          kind: "feeds",
        });
      }
    }
  }

  const netRecord = options.record?.networks?.[network];
  if (plain(netRecord)) {
    if (typeof netRecord.router === "string" && netRecord.router) {
      const routerNode = `router:${netRecord.router}`;
      artifactSet.add(routerNode);
      edges.push({
        from: routerNode,
        to: "rpc:getLedgerEntries:router-instance",
        kind: "feeds",
      });
      edges.push({
        from: routerNode,
        to: "rpc:simulateTransaction:router-config",
        kind: "feeds",
      });
      edges.push({
        from: routerNode,
        to: "rpc:simulateTransaction:migration-status",
        kind: "feeds",
      });
    }
    if (plain(netRecord.wasmHashes)) {
      for (const key of Object.keys(netRecord.wasmHashes).sort()) {
        const hash = netRecord.wasmHashes[key];
        if (typeof hash === "string" && hash) {
          const wasmNode = `wasm:${key}:${hash}`;
          artifactSet.add(wasmNode);
          edges.push({
            from: wasmNode,
            to: "rpc:getLedgerEntries:router-instance",
            kind: "verifies",
          });
        }
      }
    }
  }

  const rpcReadStages = [
    {
      id: "rpc:getNetwork",
      method: "getNetwork",
      target: "network",
      readOnly: true,
      signerRequired: false,
    },
    {
      id: "rpc:getLedgerEntries:router-instance",
      method: "getLedgerEntries",
      target: "router",
      readOnly: true,
      signerRequired: false,
    },
    {
      id: "rpc:simulateTransaction:router-config",
      method: "simulateTransaction",
      target: "router.get_config",
      readOnly: true,
      signerRequired: false,
    },
    {
      id: "rpc:simulateTransaction:rail-adapters",
      method: "simulateTransaction",
      target: "router.adapters",
      readOnly: true,
      signerRequired: false,
    },
    {
      id: "rpc:simulateTransaction:token-configs",
      method: "simulateTransaction",
      target: "router.tokens",
      readOnly: true,
      signerRequired: false,
    },
    {
      id: "rpc:simulateTransaction:migration-status",
      method: "simulateTransaction",
      target: "router.get_migration_status",
      readOnly: true,
      signerRequired: false,
    },
  ];

  edges.push({
    from: `network:${network}`,
    to: "rpc:getNetwork",
    kind: "feeds",
  });

  const sortedEdges = edges.sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to) ||
      a.kind.localeCompare(b.kind),
  );

  return {
    mode: "dependency-graph",
    readOnly: true,
    networkUsed: false,
    signerUsed: false,
    registryRevision: `git:${commit}`,
    registrySourceSha256: sourceSha256,
    network,
    nodes: {
      registryFiles: sortedFiles,
      artifactIds: [...artifactSet].sort(),
      rpcReadStages,
    },
    edges: sortedEdges,
  };
}

/** Validate and construct a read-only JSON-RPC client for HTTPS or local endpoints. */
export function rpcClient(url, fetchImpl = fetch) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
    )
  )
    throw new Error("Use HTTPS or a local RPC endpoint");
  return async (method, params = {}) => {
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
      if (!response.ok) {
        return { ok: false, error: `RPC HTTP ${response.status}` };
      }
      const data = await response.json();
      if (!plain(data) || data.error || data.result === undefined) {
        return {
          ok: false,
          error: data?.error?.message ?? `RPC ${method} failed`,
        };
      }
      return { ok: true, result: data.result };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };
}

/** Run read-only public RPC checks against an endpoint without initializing any signer. */
export async function verifyLiveEndpoint({
  rpcUrl,
  network,
  selected,
  record = null,
  fetchImpl = fetch,
}) {
  const rpc = rpcClient(rpcUrl, fetchImpl);
  const netResp = await rpc("getNetwork", {});
  const ledgerResp = await rpc("getLedgerEntries", {
    keys: record?.networks?.[network]?.router
      ? [record.networks[network].router]
      : [],
  });
  const simResp = await rpc("simulateTransaction", {
    network,
    readOnly: true,
    signer: null,
  });

  const unavailable = (resp) => ({
    status: "unavailable",
    error: resp.error,
  });

  const live = { network };
  if (netResp.ok) {
    live.networkPassphrase = netResp.result.passphrase;
    live.axelarName = netResp.result.axelarName;
    live.cctpDomain = netResp.result.cctpDomain;
  } else {
    live.networkPassphrase = unavailable(netResp);
    live.axelarName = unavailable(netResp);
    live.cctpDomain = unavailable(netResp);
  }

  if (simResp.ok) {
    if (simResp.result.tokens !== undefined) {
      live.tokens = simResp.result.tokens;
    }
    if (simResp.result.providers !== undefined) {
      live.providers = simResp.result.providers;
    }
  } else {
    const errVal = unavailable(simResp);
    const assets = selected.registry.assetsOn(network);
    live.tokens = assets.map((asset) => ({
      ...selected.registry.assetIdentity(asset),
      decimals: errVal,
      symbol: errVal,
      code: errVal,
      issuer: errVal,
      sacId: errVal,
      address: errVal,
    }));
    const rails = selected.registry.railContracts(network);
    if (rails) {
      live.providers = {};
      for (const [family, values] of [
        ["axelar-its", rails.axelar],
        ["cctp", rails.cctp],
      ]) {
        if (!values) continue;
        live.providers[family] = Object.fromEntries(
          Object.keys(values).map((k) => [k, errVal]),
        );
      }
    }
  }

  const report = compareRegistry(live, network, selected);
  return {
    ...report,
    evidenceOrigin: "live-rpc-read-only",
    readOnly: true,
    signerInitialized: false,
    rpcStages: {
      getNetwork: netResp.ok ? "ok" : "unreachable",
      getLedgerEntries: ledgerResp.ok ? "ok" : "unreachable",
      simulateTransaction: simResp.ok ? "ok" : "unreachable",
    },
  };
}

function parseCliArgs(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--graph") {
      opts.graph = true;
    } else if (
      ["--live", "--rpc", "--network", "--revision", "--record"].includes(flag)
    ) {
      const value = args[++i];
      if (!value || value.startsWith("--")) {
        throw new Error(`missing value for ${flag}`);
      }
      opts[flag.slice(2)] = value;
    } else {
      throw new Error(`unknown argument: ${flag}`);
    }
  }
  const modeCount = [Boolean(opts.live), Boolean(opts.graph), Boolean(opts.rpc)].filter(
    Boolean,
  ).length;
  if (modeCount !== 1 || !opts.network || !opts.revision) {
    throw new Error(
      "usage: verify-registry.mjs (--live SNAPSHOT.json | --rpc URL | --graph) --network CHAIN --revision git:COMMIT [--record RECORD.json]",
    );
  }
  return opts;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let selected;
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    selected = await loadRegistry(opts.revision);
    const record = opts.record ? readJsonFile(opts.record, "record") : null;
    if (opts.graph) {
      const graph = buildDependencyGraph(opts.network, selected, { record });
      process.stdout.write(`${JSON.stringify(graph, null, 2)}\n`);
    } else if (opts.rpc) {
      const report = await verifyLiveEndpoint({
        rpcUrl: opts.rpc,
        network: opts.network,
        selected,
        record,
      });
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      if (!report.healthy) process.exitCode = 1;
    } else {
      const report = compareRegistry(
        readJsonFile(opts.live, "snapshot"),
        opts.network,
        selected,
      );
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      if (!report.healthy) process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`verify-registry: ${error.message}\n`);
    process.exitCode = 2;
  } finally {
    selected?.cleanup();
  }
}
