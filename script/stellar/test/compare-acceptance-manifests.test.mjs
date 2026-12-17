import { test } from "node:test";
import assert from "node:assert/strict";
import { compareAcceptanceManifests } from "../compare-acceptance-manifests.mjs";
import { compareAcceptanceManifests as reexportedCompare } from "../verify-registry.mjs";

function makeManifest(overrides = {}) {
  return {
    schemaVersion: 1,
    fixture: "stellar-testnet-its-v1",
    evidenceOrigin: "signed-acceptance-evidence",
    candidate: {
      rail: "allbridge",
      sourceNetwork: "stellar-testnet",
      destination: "ethereum",
    },
    sourceHash: "a".repeat(64),
    destinationHash: "0x" + "b".repeat(64),
    evidence: {
      authorization: {
        status: "verified",
        developmentOnly: false,
        references: ["source:auth-1"],
      },
      railValidation: {
        status: "verified",
        references: ["dest:validation-1"],
      },
    },
    signedAcceptance: {
      signer: "release-approver",
      signedAt: "2026-11-20T00:30:00Z",
      signatureBase64: "AAAA",
    },
    ...overrides,
  };
}

test("identical signed acceptance manifests never claim delivery or transaction acceptance", () => {
  assert.equal(compareAcceptanceManifests, reexportedCompare);
  const left = makeManifest();
  const right = makeManifest();
  const report = compareAcceptanceManifests(left, right);

  assert.equal(report.identical, true);
  assert.equal(report.evidenceOrigin, "offline-manifest-comparison");
  assert.equal(report.claims.provesDelivery, false);
  assert.equal(report.claims.acceptsTransactions, false);
  assert.equal(report.claims.verifiesLiveNetworkState, false);
  assert.equal(report.effects.transactionSubmitted, false);
  assert.equal(report.effects.routeEnabled, false);
  assert.deepEqual(report.differingFixtures, []);
  assert.deepEqual(report.missingFields, []);
  assert.deepEqual(report.differingFields, []);
  assert.equal(report.proofReferences.source.identical, true);
  assert.equal(report.proofReferences.destination.identical, true);
});

test("reports differing fixtures, source/destination proof references, and missing fields in stable order", () => {
  const left = makeManifest({
    fixture: "fixture-alpha",
    sourceHash: "a".repeat(64),
    destinationHash: "0x" + "b".repeat(64),
    extraLeftOnly: "left-val",
  });
  const right = makeManifest({
    fixture: "fixture-beta",
    sourceHash: "c".repeat(64),
    destinationHash: "0x" + "d".repeat(64),
    extraRightOnly: "right-val",
    evidence: {
      authorization: {
        status: "development-only",
        developmentOnly: true,
        references: ["source:auth-2", "source:auth-1"],
      },
      railValidation: {
        status: "verified",
        references: ["dest:validation-2"],
      },
    },
  });

  const report = compareAcceptanceManifests(left, right);

  assert.equal(report.identical, false);
  assert.equal(report.claims.provesDelivery, false);
  assert.equal(report.claims.acceptsTransactions, false);

  assert.deepEqual(
    report.missingFields.map((entry) => `${entry.missingIn}:${entry.path}`),
    ["right:extraLeftOnly", "left:extraRightOnly"],
  );

  assert.deepEqual(
    report.differingFixtures.map((entry) => entry.path),
    [
      "evidence.authorization.developmentOnly",
      "evidence.authorization.status",
      "fixture",
    ],
  );

  assert.deepEqual(report.proofReferences.source, {
    left: ["a".repeat(64), "source:auth-1"],
    right: ["c".repeat(64), "source:auth-1", "source:auth-2"],
    onlyInLeft: ["a".repeat(64)],
    onlyInRight: ["c".repeat(64), "source:auth-2"],
    identical: false,
  });

  assert.deepEqual(report.proofReferences.destination, {
    left: ["0x" + "b".repeat(64), "dest:validation-1"],
    right: ["0x" + "d".repeat(64), "dest:validation-2"],
    onlyInLeft: ["0x" + "b".repeat(64), "dest:validation-1"],
    onlyInRight: ["0x" + "d".repeat(64), "dest:validation-2"],
    identical: false,
  });

  const paths = report.differingFields.map((entry) => entry.path);
  const sortedPaths = [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.deepEqual(paths, sortedPaths);
});

test("rejects non-object manifest inputs", () => {
  assert.throws(() => compareAcceptanceManifests(null, {}), /JSON objects/);
  assert.throws(() => compareAcceptanceManifests({}, []), /JSON objects/);
});
