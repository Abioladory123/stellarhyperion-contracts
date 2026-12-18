import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { compareSerializedAmounts, parseSerializedAmount } from "../src/amount-comparison.js";
import { parseAmountInput, parseUnits } from "../src/amounts.js";
import { HyperionProtocolError } from "../src/errors.js";
import {
  assertStableAmountParseVectors,
  type AmountParseApi,
  type AmountParseResult,
} from "./amount-parse-vectors.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tscBin = join(packageRoot, "node_modules", "typescript7", "bin", "tsc");
const viteBin = join(packageRoot, "node_modules", "vite", "bin", "vite.js");

const nodeApi: AmountParseApi = {
  parseUnits: parseUnits as AmountParseApi["parseUnits"],
  parseAmountInput: parseAmountInput as AmountParseApi["parseAmountInput"],
  parseSerializedAmount: parseSerializedAmount as AmountParseApi["parseSerializedAmount"],
  compareSerializedAmounts: compareSerializedAmounts as AmountParseApi["compareSerializedAmounts"],
  HyperionProtocolError,
};

describe("amount parse error stability across runtimes and browser fixture", () => {
  it("matches every expected outcome and error code in Node and inside a bundled browser fixture", () => {
    const nodeResults = assertStableAmountParseVectors(nodeApi);
    expect(nodeResults.length).toBeGreaterThan(40);

    const tempRoot = mkdtempSync(join(tmpdir(), "hyperion-amount-browser-"));
    try {
      const indexEntry = join(packageRoot, "src", "index.ts");
      const vectorsEntry = join(packageRoot, "test", "amount-parse-vectors.mjs");

      writeFileSync(
        join(tempRoot, "package.json"),
        `${JSON.stringify({ name: "amount-browser-fixture", private: true, type: "module" })}\n`,
      );
      writeFileSync(
        join(tempRoot, "tsconfig.browser.json"),
        `${JSON.stringify({
          compilerOptions: {
            target: "ES2023",
            lib: ["ES2023", "DOM"],
            module: "ESNext",
            moduleResolution: "bundler",
            strict: true,
            types: [],
            noEmit: true,
          },
          include: ["typecheck-entry.ts"],
        })}\n`,
      );
      writeFileSync(
        join(tempRoot, "typecheck-entry.ts"),
        [
          `import { parseUnits, parseAmountInput, parseSerializedAmount, compareSerializedAmounts, HyperionProtocolError } from ${JSON.stringify(join(packageRoot, "src", "index.js"))};`,
          "export const check = [parseUnits, parseAmountInput, parseSerializedAmount, compareSerializedAmounts, HyperionProtocolError, window.location.href];",
          "",
        ].join("\n"),
      );
      execFileSync(process.execPath, [tscBin, "-p", "tsconfig.browser.json"], {
        cwd: tempRoot,
        encoding: "utf8",
      });

      writeFileSync(
        join(tempRoot, "browser-fixture.mjs"),
        [
          `import { parseUnits, parseAmountInput, parseSerializedAmount, compareSerializedAmounts, HyperionProtocolError } from ${JSON.stringify(indexEntry)};`,
          `import { assertStableAmountParseVectors } from ${JSON.stringify(vectorsEntry)};`,
          "if (typeof process !== 'undefined' || typeof Buffer !== 'undefined') {",
          "  throw new Error('Browser fixture must not expose Node globals');",
          "}",
          "if (typeof window === 'undefined') {",
          "  throw new Error('Browser fixture expects a window global');",
          "}",
          "const results = assertStableAmountParseVectors({",
          "  parseUnits,",
          "  parseAmountInput,",
          "  parseSerializedAmount,",
          "  compareSerializedAmounts,",
          "  HyperionProtocolError,",
          "});",
          "window.__HYPERION_AMOUNT_RESULTS__ = JSON.stringify(results);",
          "",
        ].join("\n"),
      );
      writeFileSync(
        join(tempRoot, "vite.config.mjs"),
        [
          "export default {",
          '  logLevel: "silent",',
          "  build: {",
          '    outDir: "dist",',
          "    emptyOutDir: true,",
          "    minify: false,",
          '    target: "es2023",',
          "    lib: {",
          '      entry: "browser-fixture.mjs",',
          '      formats: ["iife"],',
          '      name: "HyperionAmountFixture",',
          '      fileName: () => "browser-fixture.iife.js",',
          "    },",
          "  },",
          "};",
          "",
        ].join("\n"),
      );

      execFileSync(process.execPath, [viteBin, "build"], {
        cwd: tempRoot,
        encoding: "utf8",
      });

      const bundleCode = readFileSync(join(tempRoot, "dist", "browser-fixture.iife.js"), "utf8");
      const sandbox: Record<string, unknown> = {
        TextEncoder,
        TextDecoder,
        console,
        __HYPERION_AMOUNT_RESULTS__: "",
      };
      sandbox.window = sandbox;
      sandbox.self = sandbox;
      sandbox.globalThis = sandbox;

      runInNewContext(bundleCode, sandbox, { timeout: 5000 });
      const rawBrowserJson = sandbox.__HYPERION_AMOUNT_RESULTS__;
      expect(typeof rawBrowserJson).toBe("string");
      const browserResults = JSON.parse(rawBrowserJson as string) as AmountParseResult[];
      expect(browserResults).toEqual(nodeResults);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
