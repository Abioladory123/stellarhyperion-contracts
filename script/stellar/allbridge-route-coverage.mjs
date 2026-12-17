#!/usr/bin/env node
/**
 * Offline Allbridge route coverage report for local Soroban fixtures.
 *
 * Inspects local Allbridge rehearsal fixtures and deployment metadata to report:
 * - which test adapters and mock rail contracts exist in the rehearsal,
 * - which mint/custody paths are simulated vs. unsimulated,
 * - which destinations are simulated vs. unsimulated or negative-test-only.
 *
 * This tool is strictly read-only and rehearsal-only. It never advertises or
 * authorizes a live Allbridge activation.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_ROOT = resolve(".");

function readTextIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  return readFileSync(filePath, "utf8");
}

function readJsonIfExists(filePath) {
  const raw = readTextIfExists(filePath);
  if (raw === null) return null;
  return JSON.parse(raw);
}

function extractRustConstU32(source, name) {
  if (!source) return null;
  const match = source.match(
    new RegExp(`pub\\s+const\\s+${name}:\\s*u32\\s*=\\s*(\\d+)\\s*;`),
  );
  return match ? Number(match[1]) : null;
}

function extractRustConstU128(source, name) {
  if (!source) return null;
  const match = source.match(
    new RegExp(`pub\\s+const\\s+${name}:\\s*u128\\s*=\\s*([\\d_]+)\\s*;`),
  );
  return match ? match[1].replaceAll("_", "") : null;
}

function extractRustConstI128(source, name) {
  if (!source) return null;
  const match = source.match(
    new RegExp(`pub\\s+const\\s+${name}:\\s*i128\\s*=\\s*([\\d_]+)\\s*;`),
  );
  return match ? match[1].replaceAll("_", "") : null;
}

/**
 * Build an Allbridge route coverage report from local repository fixtures.
 *
 * @param {object} [options]
 * @param {string} [options.repoRoot]
 * @param {string} [options.fixtureManifestPath]
 * @param {string} [options.deploymentPath]
 * @returns {object}
 */
export function buildAllbridgeRouteCoverageReport(options = {}) {
  const repoRoot = resolve(options.repoRoot ?? DEFAULT_ROOT);
  const allbridgeCrateDir = join(
    repoRoot,
    "soroban",
    "crates",
    "hyperion-adapter-allbridge",
  );
  const setupPath = join(allbridgeCrateDir, "src", "test", "setup.rs");
  const railMockPath = join(allbridgeCrateDir, "src", "test", "allbridge.rs");
  const railSrcPath = join(allbridgeCrateDir, "src", "rail.rs");
  const inboundTestPath = join(allbridgeCrateDir, "src", "test", "inbound.rs");
  const outboundTestPath = join(
    allbridgeCrateDir,
    "src",
    "test",
    "outbound.rs",
  );
  const fixtureManifestPath = resolve(
    options.fixtureManifestPath ??
      join(
        repoRoot,
        "script",
        "stellar",
        "test",
        "fixtures",
        "allbridge-development-only.json",
      ),
  );
  const deploymentPath = resolve(
    options.deploymentPath ??
      join(repoRoot, "deployments", "stellar-testnet-phase1.json"),
  );

  const setupSrc = readTextIfExists(setupPath);
  const railMockSrc = readTextIfExists(railMockPath);
  const railSrc = readTextIfExists(railSrcPath);
  const inboundSrc = readTextIfExists(inboundTestPath);
  const outboundSrc = readTextIfExists(outboundTestPath);
  const fixtureManifest = readJsonIfExists(fixtureManifestPath);
  const deployment = readJsonIfExists(deploymentPath);

  const ethChainId = extractRustConstU32(setupSrc, "ETH_CHAIN_ID");
  const baseChainId = extractRustConstU32(setupSrc, "BASE_CHAIN_ID");
  const nowhereChainId = extractRustConstU32(setupSrc, "NOWHERE_CHAIN_ID");
  const stellarChainId = extractRustConstU32(railSrc, "STELLAR_CHAIN_ID");
  const poolFeeBps = extractRustConstU32(setupSrc, "POOL_FEE_BPS");
  const gasFloat = extractRustConstI128(setupSrc, "GAS_FLOAT");
  const bridgeCost = extractRustConstU128(setupSrc, "BRIDGE_COST");
  const messengerCost = extractRustConstU128(setupSrc, "MESSENGER_COST");

  const hasMockBridge = Boolean(railMockSrc?.includes("pub struct MockBridge"));
  const hasMockMessenger = Boolean(
    railMockSrc?.includes("pub struct MockMessenger"),
  );
  const hasMockPool = Boolean(railMockSrc?.includes("pub struct MockPool"));
  const hasInboundSuite = Boolean(inboundSrc?.includes("fn new()"));
  const hasOutboundSuite = Boolean(
    outboundSrc && setupSrc?.includes("fn request("),
  );
  const omitsRailReceiverByDefault = Boolean(
    setupSrc?.includes("Deliberately no `SetRailReceiver`"),
  );

  const testnetNetwork = deployment?.networks?.["stellar-testnet"] ?? null;
  const activeAdapters = testnetNetwork?.adapters
    ? Object.keys(testnetNetwork.adapters).sort()
    : [];
  const allbridgeActive =
    activeAdapters.includes("allbridge") ||
    Boolean(testnetNetwork?.activation?.allbridge?.status === "active");

  const testAdapters = [
    {
      name: "AllbridgeAdapter",
      kind: "soroban-contract-under-test",
      simulated: Boolean(setupSrc),
      source: "soroban/crates/hyperion-adapter-allbridge/src/lib.rs",
      wiredWithRealRouter: Boolean(setupSrc?.includes("HyperionRouter")),
      notes:
        "Real Soroban AllbridgeAdapter wired to real HyperionRouter in local test World.",
    },
    {
      name: "MockBridge",
      kind: "stand-in-rail-contract",
      simulated: hasMockBridge,
      source: "soroban/crates/hyperion-adapter-allbridge/src/test/allbridge.rs",
      notes:
        "Stand-in for Allbridge Core bridge; models swap_and_bridge order, auth frames, and hash_message.",
    },
    {
      name: "MockMessenger",
      kind: "stand-in-rail-contract",
      simulated: hasMockMessenger,
      source: "soroban/crates/hyperion-adapter-allbridge/src/test/allbridge.rs",
      notes: `Stand-in for Allbridge Core messenger; models relay fee (${messengerCost ?? "unknown"} stroops).`,
    },
    {
      name: "MockPool",
      kind: "stand-in-rail-contract",
      simulated: hasMockPool,
      source: "soroban/crates/hyperion-adapter-allbridge/src/test/allbridge.rs",
      notes: `Stand-in for Allbridge Core pool; models vUSD conversion with ${poolFeeBps ?? "unknown"} bps slippage.`,
    },
    {
      name: "allbridge-development-only-manifest",
      kind: "offline-activation-fixture",
      simulated: Boolean(fixtureManifest),
      source:
        "script/stellar/test/fixtures/allbridge-development-only.json",
      authorizationStatus:
        fixtureManifest?.evidence?.authorization?.status ?? "missing",
      notes:
        "Offline evidence fixture with development-only authorization; intentionally blocked from activation.",
    },
  ];

  const custodyAndMintPaths = [
    {
      id: "soroban-outbound-custody-and-pool-swap",
      direction: "outbound",
      status: hasOutboundSuite && hasMockBridge && hasMockPool
        ? "simulated"
        : "unsimulated",
      custodyModel: "router-to-adapter-transfer-then-mock-pool-sale",
      mintingPerformed: false,
      gasModel: `native-gas-float (${gasFloat ?? "unknown"} stroops; bridge=${bridgeCost ?? "unknown"}, messenger=${messengerCost ?? "unknown"})`,
      evidence: [
        "soroban/crates/hyperion-adapter-allbridge/src/test/setup.rs",
        "soroban/crates/hyperion-adapter-allbridge/src/test/outbound.rs",
      ],
      notes:
        "HyperionRouter transfers net tokens into AllbridgeAdapter custody, then MockBridge sells into MockPool for vUSD.",
    },
    {
      id: "soroban-inbound-validator-custody-settlement",
      direction: "inbound",
      status: hasInboundSuite ? "simulated" : "unsimulated",
      custodyModel: "caller-shortfall-transfer-to-adapter-then-router-bridge-in",
      mintingPerformed: false,
      defaultWorldEnabled: !omitsRailReceiverByDefault,
      evidence: [
        "soroban/crates/hyperion-adapter-allbridge/src/test/inbound.rs",
      ],
      notes:
        "Verifies Ed25519 validator signature (HYPERION_ALLBRIDGE_VALIDATOR_V2 or bounded legacy epoch-0 window), pulls shortfall from caller, and forwards to HyperionRouter::bridge_in. World::new() omits SetRailReceiver; inbound.rs configures it explicitly.",
    },
    {
      id: "adapter-native-token-minting",
      direction: "inbound",
      status: "unsimulated",
      custodyModel: "mint-on-arrival",
      mintingPerformed: false,
      evidence: ["soroban/crates/hyperion-adapter-allbridge/src/lib.rs"],
      notes:
        "AllbridgeAdapter never mints tokens; inbound relies on existing adapter balance or caller transfer.",
    },
    {
      id: "live-allbridge-core-pool-liquidity-and-relayer",
      direction: "bidirectional",
      status: "unsimulated",
      custodyModel: "live-rail-pool-and-relayer",
      mintingPerformed: false,
      evidence: ["deployments/stellar-testnet-phase1.json"],
      notes:
        "Live Allbridge Core contracts, real pool liquidity, and off-chain relayer execution are not exercised by local fixtures.",
    },
    {
      id: "evm-allbridge-execution",
      direction: "bidirectional",
      status: "unsimulated",
      custodyModel: "evm-remote-bridge-payout",
      mintingPerformed: false,
      evidence: ["soroban/crates/hyperion-adapter-allbridge/src/test/setup.rs"],
      notes:
        "Destination EVM Allbridge bridge/pool settlement is not executed in Soroban unit fixtures.",
    },
  ];

  const destinations = [
    {
      chain: "ethereum",
      allbridgeChainId: ethChainId,
      status: ethChainId !== null ? "simulated" : "unsimulated",
      linkedByDefaultInWorld: true,
      assetMappedByDefaultInWorld: true,
      offlineEvidenceFixtureChainId:
        fixtureManifest?.candidate?.destination === "ethereum"
          ? fixtureManifest.candidate.allbridgeChainId
          : null,
      notes:
        "Linked and mapped in World::new() with MockBridge remote bridge and receive_token.",
    },
    {
      chain: "base",
      allbridgeChainId: baseChainId,
      status: baseChainId !== null ? "simulated" : "unsimulated",
      linkedByDefaultInWorld: false,
      assetMappedByDefaultInWorld: false,
      notes:
        "Registered in MockBridge/MockMessenger for multi-lane separation tests when explicitly linked.",
    },
    {
      chain: "nowhere",
      allbridgeChainId: nowhereChainId,
      status: "unsimulated",
      role: "negative-test-unregistered-chain",
      linkedByDefaultInWorld: false,
      assetMappedByDefaultInWorld: false,
      notes:
        "Unregistered chain ID used to verify refusal of unlinked/unregistered lanes.",
    },
    {
      chain: "stellar",
      allbridgeChainId: stellarChainId,
      status: "unsimulated",
      role: "self-chain-refusal",
      linkedByDefaultInWorld: false,
      assetMappedByDefaultInWorld: false,
      notes: "Self-chain ID; link_chain refuses pointing a lane at Stellar.",
    },
    ...["arbitrum", "optimism", "polygon", "solana", "bsc", "avalanche"].map(
      (chain) => ({
        chain,
        allbridgeChainId: null,
        status: "unsimulated",
        role: "production-destination-not-in-local-rehearsal",
        linkedByDefaultInWorld: false,
        assetMappedByDefaultInWorld: false,
        notes:
          "Not present in local Allbridge rehearsal fixtures; requires independent configuration and validation.",
      }),
    ),
  ];

  const unsimulatedPaths = [
    ...custodyAndMintPaths
      .filter((path) => path.status === "unsimulated")
      .map((path) => ({
        category: "custody-or-mint-path",
        id: path.id,
        reason: path.notes,
      })),
    ...destinations
      .filter((dest) => dest.status === "unsimulated")
      .map((dest) => ({
        category: "destination",
        id: dest.chain,
        reason: dest.notes,
      })),
  ];

  return {
    schemaVersion: 1,
    rehearsalOnly: true,
    liveActivationAdvertised: false,
    activeDeployment: {
      network: "stellar-testnet",
      activeAdapters,
      allbridgeActive,
      note: "Active deployment remains Stellar Testnet outbound ITS/CCTP; Allbridge is not activated.",
    },
    testAdapters,
    custodyAndMintPaths,
    destinations,
    unsimulatedPaths,
    warnings: [
      "Local rehearsal fixtures use MockBridge, MockMessenger, and MockPool stand-in contracts.",
      "Unsimulated paths are explicitly marked and must not be inferred as covered.",
      "This report never advertises or authorizes a live Allbridge activation.",
    ],
  };
}

export function formatMarkdownReport(report) {
  const lines = [
    "# Allbridge Local Fixture Route Coverage Report",
    "",
    `- **Rehearsal only**: \`${report.rehearsalOnly}\``,
    `- **Live activation advertised**: \`${report.liveActivationAdvertised}\``,
    `- **Active deployment**: \`${report.activeDeployment.network}\` (${report.activeDeployment.activeAdapters.join(", ") || "none"}; \`allbridgeActive=${report.activeDeployment.allbridgeActive}\`)`,
    "",
    "## Test Adapters & Fixtures",
    "",
    "| Name | Kind | Simulated | Notes |",
    "| --- | --- | --- | --- |",
    ...report.testAdapters.map(
      (a) => `| \`${a.name}\` | ${a.kind} | ${a.simulated ? "yes" : "no"} | ${a.notes} |`,
    ),
    "",
    "## Mint & Custody Paths",
    "",
    "| Path | Direction | Status | Minting | Custody Model |",
    "| --- | --- | --- | --- | --- |",
    ...report.custodyAndMintPaths.map(
      (p) =>
        `| \`${p.id}\` | ${p.direction} | **${p.status}** | ${p.mintingPerformed ? "yes" : "no"} | ${p.custodyModel} |`,
    ),
    "",
    "## Destinations",
    "",
    "| Chain | Allbridge Chain ID | Status | Notes |",
    "| --- | ---: | --- | --- |",
    ...report.destinations.map(
      (d) =>
        `| \`${d.chain}\` | ${d.allbridgeChainId ?? "n/a"} | **${d.status}** | ${d.notes} |`,
    ),
    "",
    "## Unsimulated Paths",
    "",
    ...report.unsimulatedPaths.map(
      (u) => `- **${u.category}** \`${u.id}\`: ${u.reason}`,
    ),
    "",
    "## Warnings",
    "",
    ...report.warnings.map((w) => `- ${w}`),
  ];
  return lines.join("\n");
}

function usage() {
  return [
    "Usage: node script/stellar/allbridge-route-coverage.mjs [--repo-root <dir>] [--format json|markdown]",
    "Generates a read-only route coverage report for local Allbridge rehearsal fixtures.",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { repoRoot: ".", format: "json" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    } else if (arg === "--repo-root" && i + 1 < argv.length) {
      opts.repoRoot = argv[++i];
    } else if (arg === "--format" && i + 1 < argv.length) {
      opts.format = argv[++i];
      if (!["json", "markdown"].includes(opts.format)) {
        throw new Error(`Unsupported format: ${opts.format}`);
      }
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const report = buildAllbridgeRouteCoverageReport({ repoRoot: opts.repoRoot });
    if (opts.format === "markdown") {
      console.log(formatMarkdownReport(report));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
