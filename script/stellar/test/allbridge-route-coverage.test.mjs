import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import {
  buildAllbridgeRouteCoverageReport,
  formatMarkdownReport,
} from "../allbridge-route-coverage.mjs";

test("reports rehearsal test adapters, custody paths, and destinations", () => {
  const report = buildAllbridgeRouteCoverageReport({ repoRoot: resolve(".") });

  assert.equal(report.schemaVersion, 1);
  assert.equal(report.rehearsalOnly, true);
  assert.equal(report.liveActivationAdvertised, false);
  assert.equal(report.activeDeployment.allbridgeActive, false);
  assert.ok(report.activeDeployment.activeAdapters.includes("axelar-its"));
  assert.ok(report.activeDeployment.activeAdapters.includes("cctp"));

  const adapterNames = report.testAdapters.map((a) => a.name);
  assert.ok(adapterNames.includes("AllbridgeAdapter"));
  assert.ok(adapterNames.includes("MockBridge"));
  assert.ok(adapterNames.includes("MockMessenger"));
  assert.ok(adapterNames.includes("MockPool"));

  const eth = report.destinations.find((d) => d.chain === "ethereum");
  assert.equal(eth.status, "simulated");
  assert.equal(eth.allbridgeChainId, 1);

  const base = report.destinations.find((d) => d.chain === "base");
  assert.equal(base.status, "simulated");
  assert.equal(base.allbridgeChainId, 9);
});

test("clearly marks unsimulated paths and never advertises live activation", () => {
  const report = buildAllbridgeRouteCoverageReport({ repoRoot: resolve(".") });

  assert.equal(report.liveActivationAdvertised, false);
  assert.ok(report.unsimulatedPaths.length > 0);

  const minting = report.custodyAndMintPaths.find(
    (p) => p.id === "adapter-native-token-minting",
  );
  assert.equal(minting.status, "unsimulated");
  assert.equal(minting.mintingPerformed, false);

  const nowhere = report.destinations.find((d) => d.chain === "nowhere");
  assert.equal(nowhere.status, "unsimulated");

  const solana = report.destinations.find((d) => d.chain === "solana");
  assert.equal(solana.status, "unsimulated");

  const md = formatMarkdownReport(report);
  assert.match(md, /Live activation advertised\*\*: `false`/);
  assert.match(md, /Unsimulated Paths/);
});

test("CLI outputs valid JSON and markdown formats", () => {
  const jsonRun = spawnSync(
    "node",
    ["script/stellar/allbridge-route-coverage.mjs", "--format", "json"],
    { encoding: "utf8" },
  );
  assert.equal(jsonRun.status, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.liveActivationAdvertised, false);
  assert.equal(parsed.rehearsalOnly, true);

  const mdRun = spawnSync(
    "node",
    ["script/stellar/allbridge-route-coverage.mjs", "--format", "markdown"],
    { encoding: "utf8" },
  );
  assert.equal(mdRun.status, 0);
  assert.match(mdRun.stdout, /# Allbridge Local Fixture Route Coverage Report/);
});
