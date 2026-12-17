import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { inspectAllbridgeRoute } from "../inspect-allbridge-route.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEV_FIXTURE = JSON.parse(
  readFileSync(
    path.join(HERE, "fixtures", "allbridge-development-only.json"),
    "utf8",
  ),
);

const FIXTURE_REGISTRY = {
  tokens: {
    USDC: {
      sacId: "CUSDC_FIXTURE",
      decimals: 7,
      routes: ["cctp", "axelar-its"],
    },
    CLOCALASSET: {
      sacId: "CLOCALASSET",
      decimals: 7,
      routes: ["allbridge"],
    },
  },
};

test("unknown token on a disabled route is distinguished from a known token", () => {
  const report = inspectAllbridgeRoute({
    token: "CUNKNOWNASSET",
    destination: "ethereum",
    registry: FIXTURE_REGISTRY,
    routeEnabled: false,
    adapterMapped: false,
  });

  assert.equal(report.classification, "unknown-token");
  assert.equal(report.tokenKnown, false);
  assert.equal(report.routeEnabled, false);
  assert.equal(report.effects.routeEnabled, false);
  assert.equal(report.effects.transactionSubmitted, false);
  assert.equal(report.effects.runtimeBehaviorChanged, false);
});

test("known token on a disabled route reports known-token-disabled-route", () => {
  const report = inspectAllbridgeRoute({
    token: "USDC",
    destination: "ethereum",
    registry: FIXTURE_REGISTRY,
    routeEnabled: false,
    adapterMapped: false,
  });

  assert.equal(report.classification, "known-token-disabled-route");
  assert.equal(report.tokenKnown, true);
  assert.equal(report.allbridgeListedInRegistry, false);
  assert.equal(report.routeEnabled, false);
  assert.match(report.explanation, /known in the fixture registry/i);
  assert.match(report.explanation, /disabled/i);

  const devReport = inspectAllbridgeRoute({
    token: "CLOCALASSET",
    destination: "ethereum",
    registry: DEV_FIXTURE,
    routeEnabled: false,
    adapterMapped: false,
  });
  assert.equal(devReport.classification, "known-token-disabled-route");
  assert.equal(devReport.tokenKnown, true);
  assert.equal(devReport.allbridgeListedInRegistry, true);
});

test("known token on an enabled route without adapter mapping reports missing mapping", () => {
  const report = inspectAllbridgeRoute({
    token: "CLOCALASSET",
    destination: "ethereum",
    registry: FIXTURE_REGISTRY,
    routeEnabled: true,
    adapterMapped: false,
  });

  assert.equal(report.classification, "known-token-missing-adapter-mapping");
  assert.equal(report.tokenKnown, true);
  assert.equal(report.routeEnabled, true);
  assert.equal(report.adapterMapped, false);
});

test("known token on an enabled route with adapter mapping reports configured", () => {
  const report = inspectAllbridgeRoute({
    token: "CLOCALASSET",
    destination: "ethereum",
    registry: FIXTURE_REGISTRY,
    routeEnabled: true,
    adapterMapped: true,
    railOpen: true,
  });

  assert.equal(report.classification, "configured");
  assert.equal(report.tokenKnown, true);
  assert.equal(report.routeEnabled, true);
  assert.equal(report.adapterMapped, true);
  assert.equal(report.railOpen, true);
});
