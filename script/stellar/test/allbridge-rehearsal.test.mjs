import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  compareRehearsalRuns,
  evaluateLaneReadiness,
  formatExactDecimal,
  formatRehearsalSummary,
  projectAllbridgeConfig,
  runLocalSeededRehearsal,
} from "../allbridge-rehearsal.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DISABLED_FIXTURE = path.join(HERE, "fixtures", "allbridge-disabled-lane.json");

function baseSeededFixture(overrides = {}) {
  return {
    adapter: "CDMOLDF4SJDEDRWTDF7XAYMSRE6L3YEHHIRF57CFWNQYNC6ZOZ5LWCWF",
    admin: "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA",
    router: "CCXPCT3YFLVANSF3AQMYCCZVGCMLTURAYQ6O6DYGQJMTKVYQL6NTOC2V",
    bridge: "CAALLBRIDGEBRIDGE000000000000000000000000000000000000000",
    native: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    validatorPublicKey: "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd",
    validatorEpoch: 1,
    network: "local",
    developmentOnly: true,
    status: "configured",
    routes: ["allbridge"],
    routeEnabled: true,
    emergencyDisabled: false,
    railOpen: true,
    destination: "ethereum",
    token: "USDC",
    decimals: 7,
    amountAtomic: "10000000",
    lanes: [{ chain: "ethereum", allbridgeChainId: 2, enabled: true }],
    ...overrides,
  };
}

// #412: Read-only Allbridge adapter configuration projection
test("configuration projection exposes only public identity, environment, and route flags", () => {
  const input = {
    ...baseSeededFixture(),
    // Out-of-scope / sensitive fields that must never appear in the projection
    privateKey: "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    gasBalance: "50000000",
    balances: { USDC: "12345" },
    signedAcceptance: { signer: "approver", signatureBase64: "AAAA" },
    activate: true,
  };

  const report = projectAllbridgeConfig(input);

  assert.equal(report.reportType, "allbridge-config-projection");
  assert.deepEqual(Object.keys(report).sort(), [
    "effects",
    "environment",
    "publicIdentity",
    "reportType",
    "routeFlags",
    "schemaVersion",
  ]);
  assert.equal(
    report.publicIdentity.adapter,
    "CDMOLDF4SJDEDRWTDF7XAYMSRE6L3YEHHIRF57CFWNQYNC6ZOZ5LWCWF",
  );
  assert.equal(report.environment.network, "local");
  assert.equal(report.routeFlags.route, "allbridge");
  assert.equal(report.routeFlags.knownInRouteTable, true);
  assert.equal(report.routeFlags.routeEnabled, true);
  assert.deepEqual(report.effects, {
    balanceReads: false,
    signatureSubmitted: false,
    routeActivated: false,
    transactionSubmitted: false,
  });

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("privateKey"), false);
  assert.equal(serialized.includes("gasBalance"), false);
  assert.equal(serialized.includes("signedAcceptance"), false);
});

// #409: Disabled-lane reporting smoke test
test("disabled fixture is never treated as ready despite presence in route table", () => {
  const fixture = JSON.parse(readFileSync(DISABLED_FIXTURE, "utf8"));
  const readiness = evaluateLaneReadiness(fixture);

  assert.equal(readiness.knownInRouteTable, true);
  assert.equal(readiness.routeEnabled, false);
  assert.equal(readiness.ready, false);
  assert.equal(readiness.accepted, false);
  assert.ok(readiness.reasons.length > 0);
  assert.equal(readiness.projection.effects.routeActivated, false);
  assert.equal(readiness.projection.effects.transactionSubmitted, false);
});

// #414: Deterministic Allbridge fixture identifiers across reruns
test("rerunning local seeded rehearsal preserves scenario identifiers while tx hash and timing vary", () => {
  const fixture = baseSeededFixture();
  const run1 = runLocalSeededRehearsal(fixture, {
    seed: "seed-414",
    startedAtMs: 1_700_000_000_000,
    durationMs: 15,
    txHash: "11".repeat(32),
  });
  const run2 = runLocalSeededRehearsal(fixture, {
    seed: "seed-414",
    startedAtMs: 1_700_000_060_000,
    durationMs: 28,
    txHash: "22".repeat(32),
  });

  assert.equal(run1.status, "success");
  assert.equal(run2.status, "success");
  assert.deepEqual(run1.identifiers, run2.identifiers);
  assert.notEqual(run1.execution.txHash, run2.execution.txHash);
  assert.notEqual(run1.execution.startedAt, run2.execution.startedAt);
  assert.notEqual(run1.execution.durationMs, run2.execution.durationMs);
});

// #411: Exact decimal quantities comparison in human-readable summary
test("one-base-unit difference is preserved in human-readable summary without rounding", () => {
  assert.equal(formatExactDecimal("9007199254740993", 7), "900719925.4740993");
  assert.equal(formatExactDecimal("9007199254740994", 7), "900719925.4740994");

  const runA = runLocalSeededRehearsal(
    baseSeededFixture({ amountAtomic: "9007199254740993" }),
    { seed: "seed-411", startedAtMs: 1_700_000_000_000, txHash: "aa".repeat(32) },
  );
  const runB = runLocalSeededRehearsal(
    baseSeededFixture({ amountAtomic: "9007199254740994" }),
    { seed: "seed-411", startedAtMs: 1_700_000_000_000, txHash: "aa".repeat(32) },
  );

  const comparison = compareRehearsalRuns(runA, runB);
  assert.equal(comparison.differenceBaseUnits, "1");
  assert.equal(comparison.equalBaseUnits, false);
  assert.equal(comparison.equalHumanReadable, false);
  assert.notEqual(formatRehearsalSummary(runA), formatRehearsalSummary(runB));
  assert.ok(comparison.summaryA.includes("900719925.4740993 USDC (9007199254740993 base units"));
  assert.ok(comparison.summaryB.includes("900719925.4740994 USDC (9007199254740994 base units"));
});
