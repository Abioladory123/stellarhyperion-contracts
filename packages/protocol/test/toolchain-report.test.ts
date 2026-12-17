import { describe, expect, it } from "vitest";

import {
  PINNED_TOOLCHAIN,
  collectToolchainReport,
  compareToolchainReports,
  parseForgeVersion,
  parseNodeVersion,
  parseNpmVersion,
} from "../scripts/toolchain-report.mjs";

const ciFixture = collectToolchainReport({
  forgeVersionOutput: "forge Version: 1.5.1-stable\nCommit SHA: 8a1b2c3d4e5f\n",
  nodeVersionOutput: "v22.14.0",
  npmVersionOutput: "10.9.2",
  capturedAt: "2026-12-17T00:00:00.000Z",
  platform: "linux",
  arch: "x64",
});

describe("native Foundry and Node runner version reporting", () => {
  it("parses native forge, node and npm version outputs", () => {
    expect(parseForgeVersion("forge Version: 1.5.1-stable\nCommit SHA: deadbeef\n")).toMatchObject({
      version: "1.5.1-stable",
      baseVersion: "1.5.1",
      commit: "deadbeef",
    });
    expect(parseForgeVersion("forge 1.5.1 (abcdef1 2025-11-01T00:00:00Z)")).toMatchObject({
      version: "1.5.1",
      baseVersion: "1.5.1",
      commit: "abcdef1",
    });
    expect(parseNodeVersion("v22.14.0")).toMatchObject({
      version: "v22.14.0",
      major: 22,
      minor: 14,
      patch: 0,
    });
    expect(parseNpmVersion("10.9.2")).toEqual({
      raw: "10.9.2",
      version: "10.9.2",
    });
  });

  it("reports matching pinned runner versions as strictly pinned and compatible", () => {
    const localMatching = collectToolchainReport({
      forgeVersionOutput: "forge 1.5.1 (8a1b2c3d4e5f 2025-11-01T00:00:00Z)",
      nodeVersionOutput: "v22.14.0",
      npmVersionOutput: "10.9.2",
      capturedAt: "2026-12-17T01:00:00.000Z",
      platform: "linux",
      arch: "x64",
    });

    expect(localMatching.expected.foundryVersion).toBe(PINNED_TOOLCHAIN.foundryVersion);
    expect(localMatching.pinning).toEqual({
      strict: true,
      foundryMatchesPin: true,
      nodeSatisfiesEngines: true,
      nodeMatchesCiMajor: true,
    });
    expect(compareToolchainReports(ciFixture, localMatching)).toEqual({
      pinningLoosened: false,
      strictPinning: true,
      compatible: true,
      mismatches: [],
    });
  });

  it("diagnoses Foundry and Node mismatches without loosening tool pinning", () => {
    const localFoundryDrift = collectToolchainReport({
      forgeVersionOutput: "forge Version: 1.4.2-stable\nCommit SHA: 1111111\n",
      nodeVersionOutput: "v20.10.0",
      npmVersionOutput: "10.2.3",
      capturedAt: "2026-12-17T01:00:00.000Z",
      platform: "darwin",
      arch: "arm64",
    });

    expect(localFoundryDrift.pinning).toEqual({
      strict: true,
      foundryMatchesPin: false,
      nodeSatisfiesEngines: false,
      nodeMatchesCiMajor: false,
    });

    const diagnosis = compareToolchainReports(ciFixture, localFoundryDrift);
    expect(diagnosis.strictPinning).toBe(true);
    expect(diagnosis.pinningLoosened).toBe(false);
    expect(diagnosis.compatible).toBe(false);
    expect(diagnosis.mismatches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tool: "foundry",
          field: "observed.forge.version",
          severity: "error",
        }),
        expect.objectContaining({
          tool: "node",
          field: "observed.node.version",
          severity: "error",
        }),
      ]),
    );
  });

  it("flags attempts to loosen FOUNDRY_VERSION pinning in local comparisons", () => {
    const loosenedLocal = collectToolchainReport({
      expectedFoundryVersion: "nightly",
      forgeVersionOutput: "forge Version: 1.6.0-nightly\nCommit SHA: 2222222\n",
      nodeVersionOutput: "v22.14.0",
      npmVersionOutput: "10.9.2",
      capturedAt: "2026-12-17T01:00:00.000Z",
    });

    const diagnosis = compareToolchainReports(ciFixture, loosenedLocal);
    expect(diagnosis.pinningLoosened).toBe(false);
    expect(diagnosis.strictPinning).toBe(true);
    expect(diagnosis.compatible).toBe(false);
    expect(diagnosis.mismatches[0]).toMatchObject({
      tool: "foundry",
      field: "expected.foundryVersion",
      ciValue: "v1.5.1",
      localValue: "nightly",
      severity: "error",
    });
  });
});
