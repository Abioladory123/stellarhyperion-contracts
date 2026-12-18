import { describe, expect, it } from "vitest";
import {
  MAX_DECIMALS,
  convertDecimals,
  floorToRepresentable,
  formatUnits,
  parseAmountInput,
  parseUnits,
  pow10,
} from "../src/amounts.js";
import { HyperionProtocolError, type HyperionErrorName } from "../src/errors.js";
import { MAX_QUOTE_AMOUNT } from "../src/quotes.js";
import { ASSETS } from "../src/registry/assets.js";

const ALL_PRECISIONS: readonly number[] = Array.from({ length: MAX_DECIMALS + 1 }, (_, d) => d);
const I128_MAX = (1n << 127n) - 1n;
const MAX_UINT256 = (1n << 256n) - 1n;

const LARGEST_ADMITTED_FIXTURES: readonly (readonly [string, bigint])[] = [
  ["i128 max (Soroban router)", I128_MAX],
  ["u128 max (MAX_QUOTE_AMOUNT)", MAX_QUOTE_AMOUNT],
  ["uint256 max (EVM word)", MAX_UINT256],
];

function expectProtocolError(fn: () => unknown, code: HyperionErrorName): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(HyperionProtocolError);
  expect((caught as HyperionProtocolError).code).toBe(code);
}

describe("decimal amounts across every supported token precision (0..MAX_DECIMALS)", () => {
  it("covers every precision configured in the static asset registry", () => {
    const precisionSet = new Set(ALL_PRECISIONS);
    for (const asset of ASSETS) {
      expect(precisionSet.has(asset.decimals)).toBe(true);
    }
    expect(precisionSet.has(0)).toBe(true);
    expect(precisionSet.has(MAX_DECIMALS)).toBe(true);
  });

  it("parses and formats one exact unit and one smallest quantum at every precision", () => {
    for (const decimals of ALL_PRECISIONS) {
      const unit = pow10(decimals);
      expect(unit).toBe(10n ** BigInt(decimals));
      expect(parseUnits("1", decimals)).toBe(unit);
      expect(parseUnits("1.", decimals)).toBe(unit);
      expect(formatUnits(unit, decimals)).toBe("1");
      expect(formatUnits(0n, decimals)).toBe("0");

      if (decimals === 0) {
        expect(formatUnits(1n, 0)).toBe("1");
      } else {
        const trailingZeros = `1.${"0".repeat(decimals)}`;
        const quantumText = `0.${"0".repeat(decimals - 1)}1`;
        expect(parseUnits(trailingZeros, decimals)).toBe(unit);
        expect(parseUnits(quantumText, decimals)).toBe(1n);
        expect(parseUnits(`.${"0".repeat(decimals - 1)}1`, decimals)).toBe(1n);
        expect(formatUnits(1n, decimals)).toBe(quantumText);
        expect(parseUnits(formatUnits(1n, decimals), decimals)).toBe(1n);
      }
    }
  });

  it("rejects one excess fractional digit at every precision without truncating", () => {
    for (const decimals of ALL_PRECISIONS) {
      const excessNonZero = decimals === 0 ? "0.1" : `0.${"0".repeat(decimals)}1`;
      const excessZero = `1.${"0".repeat(decimals + 1)}`;
      const excessLeadingDot = `.${"9".repeat(decimals + 1)}`;
      const excessPasted = `  ${excessNonZero}  `;

      for (const sample of [excessNonZero, excessZero, excessLeadingDot]) {
        expectProtocolError(() => parseUnits(sample, decimals), "AmountNotRepresentable");
        expectProtocolError(() => parseAmountInput(sample, decimals), "AmountNotRepresentable");
      }
      expectProtocolError(() => parseAmountInput(excessPasted, decimals), "AmountNotRepresentable");
    }
  });

  it("handles carries cleanly across the whole-number boundary at every precision", () => {
    for (const decimals of ALL_PRECISIONS) {
      const unit = pow10(decimals);
      if (decimals === 0) {
        expect(parseUnits("0", 0) + 1n).toBe(1n);
        expect(formatUnits(1n, 0)).toBe("1");
        expect(parseUnits("9", 0) + 1n).toBe(10n);
        expect(formatUnits(10n, 0)).toBe("10");
        const wide = "99999999999999999999";
        expect(formatUnits(parseUnits(wide, 0) + 1n, 0)).toBe("100000000000000000000");
        continue;
      }

      const nines = "9".repeat(decimals);
      const justBelowOne = parseUnits(`0.${nines}`, decimals);
      expect(justBelowOne).toBe(unit - 1n);
      expect(justBelowOne + 1n).toBe(unit);
      expect(formatUnits(justBelowOne, decimals)).toBe(`0.${nines}`);
      expect(formatUnits(justBelowOne + 1n, decimals)).toBe("1");

      const justBelowTen = parseUnits(`9.${nines}`, decimals);
      expect(justBelowTen + 1n).toBe(10n * unit);
      expect(formatUnits(justBelowTen + 1n, decimals)).toBe("10");

      // Multi-digit carry past Number.MAX_SAFE_INTEGER.
      const justBelowWide = parseUnits(`99999999999999999999.${nines}`, decimals);
      expect(formatUnits(justBelowWide + 1n, decimals)).toBe("100000000000000000000");

      // Narrowing 0.999...9 to a coarser precision floors down and never carries up to 1.
      const narrowed = convertDecimals(justBelowOne, decimals, decimals - 1);
      expect(narrowed.converted).toBe(pow10(decimals - 1) - 1n);
      expect(narrowed.dust).toBe(9n);
      expect(floorToRepresentable(justBelowOne, decimals, decimals - 1)).toBe(justBelowOne - 9n);
    }
  });

  it("round-trips formatting of the largest admitted fixtures at every precision", () => {
    for (const decimals of ALL_PRECISIONS) {
      for (const [, value] of LARGEST_ADMITTED_FIXTURES) {
        const formatted = formatUnits(value, decimals);
        expect(formatted).toMatch(/^\d+(\.\d*[1-9])?$/);
        const fraction = formatted.split(".")[1] ?? "";
        expect(fraction.length).toBeLessThanOrEqual(decimals);
        expect(parseUnits(formatted, decimals)).toBe(value);
        expect(parseAmountInput(formatted, decimals)).toEqual({ status: "valid", amount: value });

        // Truncation budgets never round a balance upward.
        for (const budget of [0, 1, decimals]) {
          const truncated = formatUnits(value, decimals, budget);
          expect(parseUnits(truncated, decimals)).toBeLessThanOrEqual(value);
        }
      }
    }
  });

  it("refuses out-of-range and non-integer precisions with InvalidDecimals", () => {
    for (const bad of [-1, MAX_DECIMALS + 1, 1.5, NaN, Infinity, -Infinity]) {
      expectProtocolError(() => parseUnits("1", bad), "InvalidDecimals");
      expectProtocolError(() => parseAmountInput("1", bad), "InvalidDecimals");
      expectProtocolError(() => formatUnits(1n, bad), "InvalidDecimals");
      expectProtocolError(() => convertDecimals(1n, bad, 6), "InvalidDecimals");
      expectProtocolError(() => convertDecimals(1n, 6, bad), "InvalidDecimals");
      expectProtocolError(() => floorToRepresentable(1n, bad, 6), "InvalidDecimals");
      expectProtocolError(() => floorToRepresentable(1n, 6, bad), "InvalidDecimals");
    }
  });
});
