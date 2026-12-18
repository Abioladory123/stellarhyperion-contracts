import {
  applyFee,
  convertDecimals,
  convertDecimalsExact,
  floorToRepresentable,
  formatUnits,
  pow10,
} from "../src/amounts.js";
import { HyperionProtocolError, type HyperionErrorName } from "../src/errors.js";

const MAX_UINT256 = (1n << 256n) - 1n;

export type RoundingCaseKind =
  "below-minimum" | "exact" | "remainder-producing" | "no-remainder" | "overflow";

export interface ConversionFixtureRow {
  readonly directionLabel: string;
  readonly from: number;
  readonly to: number;
  readonly kind: RoundingCaseKind;
  readonly amount: bigint;
  readonly expectedConverted: bigint | null;
  readonly expectedDust: bigint | null;
  readonly expectedFlooredSource: bigint | null;
  readonly expectedExactError: HyperionErrorName | null;
  readonly expectedConvertError: HyperionErrorName | null;
  readonly note: string;
}

export interface FeeConversionFixtureRow {
  readonly directionLabel: string;
  readonly from: number;
  readonly to: number;
  readonly feeBps: number;
  readonly kind: "below-minimum" | "exact" | "remainder-producing";
  readonly grossAmount: bigint;
  readonly expectedFee: bigint;
  readonly expectedNetRaw: bigint;
  readonly expectedFlooredNet: bigint;
  readonly expectedDust: bigint;
  readonly expectedConverted: bigint;
  readonly note: string;
}

export const CONVERSION_FIXTURES: readonly ConversionFixtureRow[] = [
  // Stellar 7 -> EVM 6 (narrowing by 10^1)
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "below-minimum",
    amount: 1n,
    expectedConverted: 0n,
    expectedDust: 1n,
    expectedFlooredSource: 0n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "Single stroop cannot cross; floors to 0 and keeps 1 stroop as dust",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "below-minimum",
    amount: 9n,
    expectedConverted: 0n,
    expectedDust: 9n,
    expectedFlooredSource: 0n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "Largest sub-quantum amount floors to 0 (never rounds up to 1)",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "exact",
    amount: 10n,
    expectedConverted: 1n,
    expectedDust: 0n,
    expectedFlooredSource: 10n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Smallest exact crossing unit (1 micro-USDC)",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "exact",
    amount: 10_000_000n,
    expectedConverted: 1_000_000n,
    expectedDust: 0n,
    expectedFlooredSource: 10_000_000n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "One whole USDC",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "remainder-producing",
    amount: 11n,
    expectedConverted: 1n,
    expectedDust: 1n,
    expectedFlooredSource: 10n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "One micro-USDC crosses; 1 stroop remains on source",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "remainder-producing",
    amount: 10_000_001n,
    expectedConverted: 1_000_000n,
    expectedDust: 1n,
    expectedFlooredSource: 10_000_000n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "One USDC plus 1 stroop dust",
  },
  {
    directionLabel: "7 -> 6 (Stellar to EVM)",
    from: 7,
    to: 6,
    kind: "remainder-producing",
    amount: 19_999_999n,
    expectedConverted: 1_999_999n,
    expectedDust: 9n,
    expectedFlooredSource: 19_999_990n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "Retains 9 stroops instead of rounding up to 2_000_000",
  },

  // EVM 6 -> Stellar 7 (widening by 10^1)
  {
    directionLabel: "6 -> 7 (EVM to Stellar)",
    from: 6,
    to: 7,
    kind: "below-minimum",
    amount: 0n,
    expectedConverted: 0n,
    expectedDust: 0n,
    expectedFlooredSource: 0n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Zero converts to 0 with no dust; routers reject 0 as below minimum",
  },
  {
    directionLabel: "6 -> 7 (EVM to Stellar)",
    from: 6,
    to: 7,
    kind: "exact",
    amount: 1n,
    expectedConverted: 10n,
    expectedDust: 0n,
    expectedFlooredSource: 1n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Smallest EVM unit scales cleanly to 10 stroops",
  },
  {
    directionLabel: "6 -> 7 (EVM to Stellar)",
    from: 6,
    to: 7,
    kind: "exact",
    amount: 1_000_000n,
    expectedConverted: 10_000_000n,
    expectedDust: 0n,
    expectedFlooredSource: 1_000_000n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "One whole USDC",
  },
  {
    directionLabel: "6 -> 7 (EVM to Stellar)",
    from: 6,
    to: 7,
    kind: "no-remainder",
    amount: 1_234_567n,
    expectedConverted: 12_345_670n,
    expectedDust: 0n,
    expectedFlooredSource: 1_234_567n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Widening never produces decimal dust",
  },
  {
    directionLabel: "6 -> 7 (EVM to Stellar)",
    from: 6,
    to: 7,
    kind: "overflow",
    amount: MAX_UINT256 / 10n + 1n,
    expectedConverted: null,
    expectedDust: null,
    expectedFlooredSource: MAX_UINT256 / 10n + 1n,
    expectedExactError: "DecimalOverflow",
    expectedConvertError: "DecimalOverflow",
    note: "First value whose x10 product exceeds uint256 max",
  },

  // Same precision (6 -> 6 and 7 -> 7)
  {
    directionLabel: "6 -> 6 (same precision)",
    from: 6,
    to: 6,
    kind: "below-minimum",
    amount: 0n,
    expectedConverted: 0n,
    expectedDust: 0n,
    expectedFlooredSource: 0n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Identity; zero is rejected by routers/applyFee",
  },
  {
    directionLabel: "6 -> 6 (same precision)",
    from: 6,
    to: 6,
    kind: "exact",
    amount: 1n,
    expectedConverted: 1n,
    expectedDust: 0n,
    expectedFlooredSource: 1n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Identity; every positive unit survives unchanged",
  },
  {
    directionLabel: "6 -> 6 (same precision)",
    from: 6,
    to: 6,
    kind: "no-remainder",
    amount: 1_234_567n,
    expectedConverted: 1_234_567n,
    expectedDust: 0n,
    expectedFlooredSource: 1_234_567n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Equal precision never produces decimal dust",
  },
  {
    directionLabel: "7 -> 7 (same precision)",
    from: 7,
    to: 7,
    kind: "below-minimum",
    amount: 0n,
    expectedConverted: 0n,
    expectedDust: 0n,
    expectedFlooredSource: 0n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Identity; zero is rejected by routers/applyFee",
  },
  {
    directionLabel: "7 -> 7 (same precision)",
    from: 7,
    to: 7,
    kind: "exact",
    amount: 10_000_000n,
    expectedConverted: 10_000_000n,
    expectedDust: 0n,
    expectedFlooredSource: 10_000_000n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Identity; one whole 7-decimal unit",
  },
  {
    directionLabel: "7 -> 7 (same precision)",
    from: 7,
    to: 7,
    kind: "no-remainder",
    amount: 12_345_678n,
    expectedConverted: 12_345_678n,
    expectedDust: 0n,
    expectedFlooredSource: 12_345_678n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Equal precision never produces decimal dust",
  },

  // 18 -> 6 and 18 -> 7 (standard ERC-20 precision to USDC / Stellar)
  {
    directionLabel: "18 -> 6 (ERC-20 to 6-dec)",
    from: 18,
    to: 6,
    kind: "below-minimum",
    amount: 999_999_999_999n,
    expectedConverted: 0n,
    expectedDust: 999_999_999_999n,
    expectedFlooredSource: 0n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "10^12 - 1 wei floors to 0",
  },
  {
    directionLabel: "18 -> 6 (ERC-20 to 6-dec)",
    from: 18,
    to: 6,
    kind: "exact",
    amount: 1_000_000_000_000n,
    expectedConverted: 1n,
    expectedDust: 0n,
    expectedFlooredSource: 1_000_000_000_000n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Exact 10^12 wei quantum equals 1 destination base unit",
  },
  {
    directionLabel: "18 -> 6 (ERC-20 to 6-dec)",
    from: 18,
    to: 6,
    kind: "remainder-producing",
    amount: 1_000_000_000_000_000_001n,
    expectedConverted: 1_000_000n,
    expectedDust: 1n,
    expectedFlooredSource: 1_000_000_000_000_000_000n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "1 token + 1 wei leaves 1 wei retained as dust",
  },
  {
    directionLabel: "18 -> 7 (ERC-20 to Stellar)",
    from: 18,
    to: 7,
    kind: "below-minimum",
    amount: 99_999_999_999n,
    expectedConverted: 0n,
    expectedDust: 99_999_999_999n,
    expectedFlooredSource: 0n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "10^11 - 1 wei floors to 0 stroops",
  },
  {
    directionLabel: "18 -> 7 (ERC-20 to Stellar)",
    from: 18,
    to: 7,
    kind: "exact",
    amount: 100_000_000_000n,
    expectedConverted: 1n,
    expectedDust: 0n,
    expectedFlooredSource: 100_000_000_000n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Exact 10^11 wei quantum equals 1 stroop",
  },
  {
    directionLabel: "18 -> 7 (ERC-20 to Stellar)",
    from: 18,
    to: 7,
    kind: "remainder-producing",
    amount: 1_000_000_099_999_999_999n,
    expectedConverted: 10_000_000n,
    expectedDust: 99_999_999_999n,
    expectedFlooredSource: 1_000_000_000_000_000_000n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "1 token + (10^11 - 1) wei retains all sub-stroop dust",
  },

  // 6 -> 18 and 7 -> 18 (widening to 18-dec ERC-20)
  {
    directionLabel: "6 -> 18 (6-dec to ERC-20)",
    from: 6,
    to: 18,
    kind: "exact",
    amount: 1n,
    expectedConverted: 1_000_000_000_000n,
    expectedDust: 0n,
    expectedFlooredSource: 1n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Scales by 10^12 with zero dust",
  },
  {
    directionLabel: "7 -> 18 (Stellar to ERC-20)",
    from: 7,
    to: 18,
    kind: "exact",
    amount: 1n,
    expectedConverted: 100_000_000_000n,
    expectedDust: 0n,
    expectedFlooredSource: 1n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Scales by 10^11 with zero dust",
  },

  // Extreme MAX_DECIMALS boundaries (38 -> 0 and 0 -> 38)
  {
    directionLabel: "38 -> 0 (max narrowing)",
    from: 38,
    to: 0,
    kind: "below-minimum",
    amount: pow10(38) - 1n,
    expectedConverted: 0n,
    expectedDust: pow10(38) - 1n,
    expectedFlooredSource: 0n,
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "10^38 - 1 floors to 0",
  },
  {
    directionLabel: "38 -> 0 (max narrowing)",
    from: 38,
    to: 0,
    kind: "exact",
    amount: pow10(38),
    expectedConverted: 1n,
    expectedDust: 0n,
    expectedFlooredSource: pow10(38),
    expectedExactError: null,
    expectedConvertError: null,
    note: "Exact 10^38 quantum",
  },
  {
    directionLabel: "38 -> 0 (max narrowing)",
    from: 38,
    to: 0,
    kind: "remainder-producing",
    amount: pow10(38) + 42n,
    expectedConverted: 1n,
    expectedDust: 42n,
    expectedFlooredSource: pow10(38),
    expectedExactError: "AmountNotRepresentable",
    expectedConvertError: null,
    note: "Retains 42 source base units",
  },
  {
    directionLabel: "0 -> 38 (max widening)",
    from: 0,
    to: 38,
    kind: "exact",
    amount: 1n,
    expectedConverted: pow10(38),
    expectedDust: 0n,
    expectedFlooredSource: 1n,
    expectedExactError: null,
    expectedConvertError: null,
    note: "Scales by 10^38 with zero dust",
  },
  {
    directionLabel: "0 -> 38 (max widening)",
    from: 0,
    to: 38,
    kind: "overflow",
    amount: MAX_UINT256 / pow10(38) + 1n,
    expectedConverted: null,
    expectedDust: null,
    expectedFlooredSource: MAX_UINT256 / pow10(38) + 1n,
    expectedExactError: "DecimalOverflow",
    expectedConvertError: "DecimalOverflow",
    note: "First integer whose x10^38 product exceeds uint256 max",
  },
];

export const FEE_CONVERSION_FIXTURES: readonly FeeConversionFixtureRow[] = [
  {
    directionLabel: "7 -> 6",
    from: 7,
    to: 6,
    feeBps: 30,
    kind: "below-minimum",
    grossAmount: 9n,
    expectedFee: 0n,
    expectedNetRaw: 9n,
    expectedFlooredNet: 0n,
    expectedDust: 9n,
    expectedConverted: 0n,
    note: "Fee rounds down to 0, then 9 stroops fall below 1 micro-USDC",
  },
  {
    directionLabel: "7 -> 6",
    from: 7,
    to: 6,
    feeBps: 30,
    kind: "exact",
    grossAmount: 10n,
    expectedFee: 0n,
    expectedNetRaw: 10n,
    expectedFlooredNet: 10n,
    expectedDust: 0n,
    expectedConverted: 1n,
    note: "Sub-unit fee rounds down to 0; full 10 stroops cross as 1 micro-USDC",
  },
  {
    directionLabel: "7 -> 6",
    from: 7,
    to: 6,
    feeBps: 30,
    kind: "exact",
    grossAmount: 10_000_000n,
    expectedFee: 30_000n,
    expectedNetRaw: 9_970_000n,
    expectedFlooredNet: 9_970_000n,
    expectedDust: 0n,
    expectedConverted: 997_000n,
    note: "1 USDC at 30 bps produces an exact fee and zero dust",
  },
  {
    directionLabel: "7 -> 6",
    from: 7,
    to: 6,
    feeBps: 30,
    kind: "remainder-producing",
    grossAmount: 10_001_000n,
    expectedFee: 30_003n,
    expectedNetRaw: 9_970_997n,
    expectedFlooredNet: 9_970_990n,
    expectedDust: 7n,
    expectedConverted: 997_099n,
    note: "Even an exact 1000-stroop gross yields a 30_003 fee leaving 7 stroops of dust",
  },
  {
    directionLabel: "7 -> 6",
    from: 7,
    to: 6,
    feeBps: 100,
    kind: "remainder-producing",
    grossAmount: 100n,
    expectedFee: 1n,
    expectedNetRaw: 99n,
    expectedFlooredNet: 90n,
    expectedDust: 9n,
    expectedConverted: 9n,
    note: "1% cap fee leaves 99 stroops; 9 stroops retained instead of rounding up",
  },
  {
    directionLabel: "6 -> 7",
    from: 6,
    to: 7,
    feeBps: 30,
    kind: "exact",
    grossAmount: 1n,
    expectedFee: 0n,
    expectedNetRaw: 1n,
    expectedFlooredNet: 1n,
    expectedDust: 0n,
    expectedConverted: 10n,
    note: "Fee floors to 0; widening never introduces dust",
  },
  {
    directionLabel: "6 -> 7",
    from: 6,
    to: 7,
    feeBps: 30,
    kind: "exact",
    grossAmount: 1_000_001n,
    expectedFee: 3_000n,
    expectedNetRaw: 997_001n,
    expectedFlooredNet: 997_001n,
    expectedDust: 0n,
    expectedConverted: 9_970_010n,
    note: "Fee 3000.003 floors to 3000; widened net is exact",
  },
  {
    directionLabel: "18 -> 6",
    from: 18,
    to: 6,
    feeBps: 30,
    kind: "remainder-producing",
    grossAmount: 1_000_000_000_000n,
    expectedFee: 3_000_000_000n,
    expectedNetRaw: 997_000_000_000n,
    expectedFlooredNet: 0n,
    expectedDust: 997_000_000_000n,
    expectedConverted: 0n,
    note: "Exact 1-micro-USDC gross drops below 1 micro-USDC after the 30 bps fee",
  },
];

function exactOutcomeText(amount: bigint, from: number, to: number): string {
  try {
    return `\`${convertDecimalsExact(amount, from, to).toString()}\``;
  } catch (error) {
    if (error instanceof HyperionProtocolError) return `\`${error.code}\``;
    throw error;
  }
}

export function renderRoundingGridMarkdown(): string {
  const conversionLines = [
    "### Decimal conversion and flooring",
    "",
    "| Direction | Case | Source (base units) | Source (decimal) | `converted` (dest units) | `dust` (source units) | `floorToRepresentable` (source units) | `convertDecimalsExact` | Notes |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ...CONVERSION_FIXTURES.map((row) => {
      const floored = floorToRepresentable(row.amount, row.from, row.to);
      const sourceDec = formatUnits(row.amount, row.from);
      let convertedCell: string;
      let dustCell: string;
      try {
        const res = convertDecimals(row.amount, row.from, row.to);
        convertedCell = `\`${res.converted.toString()}\``;
        dustCell = `\`${res.dust.toString()}\``;
      } catch (error) {
        if (!(error instanceof HyperionProtocolError)) throw error;
        convertedCell = `\`${error.code}\``;
        dustCell = "—";
      }
      const exactCell = exactOutcomeText(row.amount, row.from, row.to);
      return `| ${row.directionLabel} | \`${row.kind}\` | \`${row.amount.toString()}\` | \`${sourceDec}\` | ${convertedCell} | ${dustCell} | \`${floored.toString()}\` | ${exactCell} | ${row.note} |`;
    }),
    "",
    "### Outbound fee plus decimal conversion",
    "",
    "| Direction | Fee (bps) | Case | Gross (source) | `fee` (source) | `net` before floor (source) | `floorToRepresentable` (source) | `dust` retained (source) | `converted` (dest) | Notes |",
    "| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ...FEE_CONVERSION_FIXTURES.map((row) => {
      const { net, fee } = applyFee(row.grossAmount, row.feeBps);
      const flooredNet = floorToRepresentable(net, row.from, row.to);
      const { converted, dust } = convertDecimals(net, row.from, row.to);
      return `| ${row.directionLabel} | \`${String(row.feeBps)}\` | \`${row.kind}\` | \`${row.grossAmount.toString()}\` | \`${fee.toString()}\` | \`${net.toString()}\` | \`${flooredNet.toString()}\` | \`${dust.toString()}\` | \`${converted.toString()}\` | ${row.note} |`;
    }),
  ];
  return conversionLines.join("\n");
}
