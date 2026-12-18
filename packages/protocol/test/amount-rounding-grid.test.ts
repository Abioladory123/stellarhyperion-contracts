import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  applyFee,
  convertDecimals,
  convertDecimalsExact,
  floorToRepresentable,
} from "../src/amounts.js";
import { HyperionProtocolError } from "../src/errors.js";
import {
  CONVERSION_FIXTURES,
  FEE_CONVERSION_FIXTURES,
  renderRoundingGridMarkdown,
} from "./amount-rounding-fixture.js";

const BEGIN_MARKER = "<!-- BEGIN GENERATED GRID -->";
const END_MARKER = "<!-- END GENERATED GRID -->";
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const docPath = resolve(repoRoot, "docs", "AMOUNT_ROUNDING_GRID.md");

describe("rounding and retained-remainder example grid", () => {
  it("matches convertDecimals, convertDecimalsExact, and floorToRepresentable on every fixture row", () => {
    for (const row of CONVERSION_FIXTURES) {
      const floored = floorToRepresentable(row.amount, row.from, row.to);
      expect(floored).toBe(row.expectedFlooredSource);

      if (row.expectedConvertError !== null) {
        let caught: unknown;
        try {
          convertDecimals(row.amount, row.from, row.to);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(HyperionProtocolError);
        expect((caught as HyperionProtocolError).code).toBe(row.expectedConvertError);
      } else {
        const res = convertDecimals(row.amount, row.from, row.to);
        expect(res.converted).toBe(row.expectedConverted);
        expect(res.dust).toBe(row.expectedDust);
        expect(floored + res.dust).toBe(row.amount);
        expect(convertDecimals(floored, row.from, row.to).dust).toBe(0n);
      }

      if (row.expectedExactError !== null) {
        let caught: unknown;
        try {
          convertDecimalsExact(row.amount, row.from, row.to);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(HyperionProtocolError);
        expect((caught as HyperionProtocolError).code).toBe(row.expectedExactError);
      } else {
        expect(convertDecimalsExact(row.amount, row.from, row.to)).toBe(row.expectedConverted);
      }
    }
  });

  it("matches applyFee followed by floorToRepresentable and convertDecimals on every fee row", () => {
    for (const row of FEE_CONVERSION_FIXTURES) {
      const { net, fee } = applyFee(row.grossAmount, row.feeBps);
      expect(fee).toBe(row.expectedFee);
      expect(net).toBe(row.expectedNetRaw);
      expect(fee + net).toBe(row.grossAmount);
      expect(fee * 10_000n).toBeLessThanOrEqual(row.grossAmount * BigInt(row.feeBps));

      const flooredNet = floorToRepresentable(net, row.from, row.to);
      const { converted, dust } = convertDecimals(net, row.from, row.to);
      expect(flooredNet).toBe(row.expectedFlooredNet);
      expect(dust).toBe(row.expectedDust);
      expect(converted).toBe(row.expectedConverted);
      expect(flooredNet + dust).toBe(net);
      expect(fee + flooredNet + dust).toBe(row.grossAmount);
    }
  });

  it("keeps docs/AMOUNT_ROUNDING_GRID.md byte-identical to the rendered fixture", () => {
    const doc = readFileSync(docPath, "utf8");
    const start = doc.indexOf(BEGIN_MARKER);
    const end = doc.indexOf(END_MARKER);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const actual = doc.slice(start + BEGIN_MARKER.length, end).trim();
    expect(actual).toBe(renderRoundingGridMarkdown().trim());
  });
});
