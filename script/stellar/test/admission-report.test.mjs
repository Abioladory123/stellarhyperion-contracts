import test from "node:test";
import assert from "node:assert/strict";

import {
  assertAdmissionPassed,
  DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS,
  evaluateArtifactAdmission,
} from "../admission-report.mjs";

test("evaluateArtifactAdmission computes headroom, compares against previous build, and records protocol assumptions", () => {
  const previousReport = {
    contracts: [
      {
        name: "hyperion_router",
        sizeBytes: 40_000,
        sha256: "a".repeat(64),
      },
    ],
  };

  const report = evaluateArtifactAdmission({
    previousReport,
    artifacts: [
      {
        name: "hyperion_router",
        sizeBytes: 42_000,
        sha256: "b".repeat(64),
        simulatedResources: {
          cpuInsns: 12_000_000,
          readBytes: 8_192,
          writeBytes: 2_048,
        },
      },
    ],
  });

  assert.equal(report.admitted, true);
  assert.equal(report.unsigned, true);
  assert.deepEqual(report.protocolAssumptions, DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS);
  assert.equal(report.contracts[0].headroomBytes, 65_536 - 42_000);
  assert.equal(report.contracts[0].comparison.sizeDeltaBytes, 2_000);
  assert.equal(report.contracts[0].comparison.changed, true);
  assert.equal(report.contracts[0].simulatedResources.cpuHeadroom, 88_000_000);
  assert.doesNotThrow(() => assertAdmissionPassed(report));
});

test("oversized WASM or over-budget simulated resources fail admission before signing", () => {
  const oversized = evaluateArtifactAdmission({
    artifacts: [
      {
        name: "hyperion_router",
        sizeBytes: DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS.maxWasmBytes + 1,
        sha256: "c".repeat(64),
      },
    ],
  });

  assert.equal(oversized.admitted, false);
  assert.equal(oversized.contracts[0].oversized, true);
  assert.throws(() => assertAdmissionPassed(oversized), /oversized WASM/);

  const overBudget = evaluateArtifactAdmission({
    artifacts: [
      {
        name: "hyperion_router",
        sizeBytes: 10_000,
        sha256: "d".repeat(64),
        simulatedResources: {
          cpuInsns: DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS.maxCpuInsns + 1,
          readBytes: 1024,
          writeBytes: 1024,
        },
      },
    ],
  });

  assert.equal(overBudget.admitted, false);
  assert.throws(() => assertAdmissionPassed(overBudget), /cpuInsns/);
});
