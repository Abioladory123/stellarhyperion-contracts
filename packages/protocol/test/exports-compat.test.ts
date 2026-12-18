import { describe, expect, it } from "vitest";

import {
  SUPPORTED_RESOLUTION_MODES,
  UNSUPPORTED_RESOLUTION_MODES,
  buildConsumerTsconfig,
  resolveModeSpec,
  verifyExportModes,
} from "../scripts/verify-exports.mjs";

describe("TypeScript export compatibility checker", () => {
  it("recognizes Node16, NodeNext, and bundler resolution modes", () => {
    expect(Object.keys(SUPPORTED_RESOLUTION_MODES)).toEqual(["node16", "nodenext", "bundler"]);
    expect(resolveModeSpec("NodeNext")).toEqual({
      mode: "nodenext",
      supported: true,
      module: "NodeNext",
      moduleResolution: "NodeNext",
    });
    expect(resolveModeSpec("bundler")).toEqual({
      mode: "bundler",
      supported: true,
      module: "ESNext",
      moduleResolution: "bundler",
    });
    expect(buildConsumerTsconfig(resolveModeSpec("node16")).compilerOptions.moduleResolution).toBe(
      "Node16",
    );
  });

  it("reports unsupported resolution modes explicitly instead of falling back", () => {
    for (const mode of Object.keys(UNSUPPORTED_RESOLUTION_MODES)) {
      const spec = resolveModeSpec(mode);
      expect(spec.supported).toBe(false);
      expect(spec.supported ? "" : spec.reason.length).toBeGreaterThan(0);
      expect(() => buildConsumerTsconfig(spec)).toThrow(/unsupported TypeScript resolution mode/);
    }

    const unknown = resolveModeSpec("amd");
    expect(unknown.supported).toBe(false);
    expect(unknown.supported ? "" : unknown.reason).toMatch(
      /unknown TypeScript moduleResolution mode/,
    );

    expect(() => verifyExportModes(new Map(), { modes: ["node10"] })).toThrow(
      /unsupported TypeScript resolution mode "node10"/,
    );
  });
});
