import { describe, expect, it } from "vitest";
import {
  MAX_SERIALIZED_AMOUNT_CHARS,
  compareSerializedAmounts,
  parseSerializedAmount,
  type SerializedAmount,
} from "../src/amount-comparison.js";
import { MAX_DECIMALS } from "../src/amounts.js";
import { HyperionProtocolError, type HyperionErrorName } from "../src/errors.js";
import { MAX_QUOTE_AMOUNT } from "../src/quotes.js";
import {
  ASSETS,
  assetIdentity,
  sameAssetIdentity,
  type AssetIdentity,
} from "../src/registry/assets.js";
import { C_ADDR, G_ADDR, M_ADDR, MUXED_ID, USDC_MAINNET_ISSUER, ZERO_ACCOUNT } from "./fixtures.js";

const BASE_USDC: AssetIdentity = {
  family: "evm",
  chain: "base",
  representation: "native",
  address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

const BASE_USDC_LOWER: AssetIdentity = {
  family: "evm",
  chain: "base",
  representation: "native",
  address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
};

const BASE_USDC_ITS: AssetIdentity = {
  family: "evm",
  chain: "base",
  representation: "its",
  address: "0x9999999999999999999999999999999999999999",
};

const BASE_USDC_ITS_SAME_ADDR: AssetIdentity = {
  family: "evm",
  chain: "base",
  representation: "its",
  address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

const BASE_USDC_OTHER_ADDR: AssetIdentity = {
  family: "evm",
  chain: "base",
  representation: "native",
  address: "0x1111111111111111111111111111111111111111",
};

const ETH_USDC: AssetIdentity = {
  family: "evm",
  chain: "ethereum",
  representation: "native",
  address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
};

const ETH_USDC_SAME_ADDR: AssetIdentity = {
  family: "evm",
  chain: "ethereum",
  representation: "native",
  address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

const STELLAR_USDC_MAIN: AssetIdentity = {
  family: "stellar",
  chain: "stellar",
  representation: "native",
  code: "USDC",
  issuer: USDC_MAINNET_ISSUER,
};

const STELLAR_USDC_OTHER_ISSUER: AssetIdentity = {
  family: "stellar",
  chain: "stellar",
  representation: "native",
  code: "USDC",
  issuer: G_ADDR,
};

const STELLAR_EURC_SAME_ISSUER: AssetIdentity = {
  family: "stellar",
  chain: "stellar",
  representation: "native",
  code: "EURC",
  issuer: USDC_MAINNET_ISSUER,
};

const STELLAR_USDC_ITS: AssetIdentity = {
  family: "stellar",
  chain: "stellar",
  representation: "its",
  code: "USDC",
  issuer: USDC_MAINNET_ISSUER,
};

const STELLAR_USDC_TESTNET: AssetIdentity = {
  family: "stellar",
  chain: "stellar-testnet",
  representation: "native",
  code: "USDC",
  issuer: USDC_MAINNET_ISSUER,
};

const I128_MAX = (1n << 127n) - 1n;
const MAX_UINT256 = (1n << 256n) - 1n;

function labeled(
  amount: string,
  unit: "base-units" | "decimal" = "base-units",
  overrides: Partial<SerializedAmount> = {},
): SerializedAmount {
  return {
    amount,
    unit,
    asset: BASE_USDC,
    decimals: 6,
    symbol: "USDC",
    ...overrides,
  };
}

function expectCode(fn: () => unknown, code: HyperionErrorName): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(HyperionProtocolError);
  expect((caught as HyperionProtocolError).code).toBe(code);
}

describe("compareSerializedAmounts", () => {
  it("orders base-unit, decimal, and mixed JSON amounts exactly", () => {
    expect(compareSerializedAmounts(labeled("1000000"), labeled("1000000"))).toBe(0);
    expect(compareSerializedAmounts(labeled("999999"), labeled("1000000"))).toBe(-1);
    expect(compareSerializedAmounts(labeled("1000001"), labeled("1000000"))).toBe(1);

    expect(compareSerializedAmounts(labeled("1", "decimal"), labeled("1.000000", "decimal"))).toBe(
      0,
    );
    expect(
      compareSerializedAmounts(labeled("1000000", "base-units"), labeled("1", "decimal")),
    ).toBe(0);
    expect(
      compareSerializedAmounts(labeled("1500000", "base-units"), labeled("1.50", "decimal")),
    ).toBe(0);
    expect(
      compareSerializedAmounts(labeled("1499999", "base-units"), labeled("1.5", "decimal")),
    ).toBe(-1);
    expect(
      compareSerializedAmounts(labeled("1500001", "base-units"), labeled("1.5", "decimal")),
    ).toBe(1);
    expect(
      compareSerializedAmounts(labeled("0", "base-units"), labeled("0.000000", "decimal")),
    ).toBe(0);
  });

  it("preserves exact ordering past Number.MAX_SAFE_INTEGER through uint256 and JSON round trips", () => {
    const pairs: readonly (readonly [bigint, bigint])[] = [
      [MUXED_ID - 1n, MUXED_ID],
      [I128_MAX - 1n, I128_MAX],
      [MAX_QUOTE_AMOUNT - 1n, MAX_QUOTE_AMOUNT],
      [MAX_UINT256 - 1n, MAX_UINT256],
      [MAX_UINT256, MAX_UINT256 + 1n],
    ];
    for (const [small, large] of pairs) {
      const left = JSON.parse(JSON.stringify(labeled(small.toString()))) as SerializedAmount;
      const right = JSON.parse(JSON.stringify(labeled(large.toString()))) as SerializedAmount;
      expect(compareSerializedAmounts(left, right)).toBe(-1);
      expect(compareSerializedAmounts(right, left)).toBe(1);
      expect(compareSerializedAmounts(left, left)).toBe(0);
    }
  });

  it("treats EVM addresses case-insensitively to match sameAssetIdentity", () => {
    const checksummed = labeled("42", "base-units", { asset: BASE_USDC });
    const lowercase = labeled("42", "base-units", { asset: BASE_USDC_LOWER });
    expect(compareSerializedAmounts(checksummed, lowercase)).toBe(0);
  });

  it("compares Stellar amounts across exact identity matches", () => {
    const left = labeled("10000000", "base-units", {
      asset: STELLAR_USDC_MAIN,
      decimals: 7,
    });
    const right = labeled("1.0000000", "decimal", {
      asset: STELLAR_USDC_MAIN,
      decimals: 7,
    });
    expect(compareSerializedAmounts(left, right)).toBe(0);
  });

  it("supports zero-decimal assets without fractional digits", () => {
    const left = labeled("5", "base-units", { decimals: 0 });
    const right = labeled("5", "decimal", { decimals: 0 });
    expect(compareSerializedAmounts(left, right)).toBe(0);
    expectCode(
      () => compareSerializedAmounts(left, labeled("5.0", "decimal", { decimals: 0 })),
      "AmountNotRepresentable",
    );
  });

  it("rejects distinct asset identities even when decimals and symbol agree", () => {
    const evmMismatches: readonly (readonly [string, AssetIdentity, AssetIdentity])[] = [
      ["native vs its representation", BASE_USDC, BASE_USDC_ITS],
      ["native vs its at the same address", BASE_USDC, BASE_USDC_ITS_SAME_ADDR],
      ["different EVM address on same chain", BASE_USDC, BASE_USDC_OTHER_ADDR],
      ["different EVM chain", BASE_USDC, ETH_USDC],
      ["different EVM chain with identical address", BASE_USDC, ETH_USDC_SAME_ADDR],
    ];
    for (const [, leftAsset, rightAsset] of evmMismatches) {
      expect(sameAssetIdentity(leftAsset, rightAsset)).toBe(false);
      expectCode(
        () =>
          compareSerializedAmounts(
            labeled("100", "base-units", { asset: leftAsset, decimals: 6, symbol: "USDC" }),
            labeled("100", "base-units", { asset: rightAsset, decimals: 6, symbol: "USDC" }),
          ),
        "InvalidAmount",
      );
    }

    const stellarMismatches: readonly (readonly [string, AssetIdentity, AssetIdentity])[] = [
      ["different issuer", STELLAR_USDC_MAIN, STELLAR_USDC_OTHER_ISSUER],
      ["different asset code", STELLAR_USDC_MAIN, STELLAR_EURC_SAME_ISSUER],
      ["different representation", STELLAR_USDC_MAIN, STELLAR_USDC_ITS],
      ["mainnet vs testnet", STELLAR_USDC_MAIN, STELLAR_USDC_TESTNET],
      ["evm vs stellar with matching decimals and symbol", BASE_USDC, STELLAR_USDC_MAIN],
    ];
    for (const [, leftAsset, rightAsset] of stellarMismatches) {
      expect(sameAssetIdentity(leftAsset, rightAsset)).toBe(false);
      expectCode(
        () =>
          compareSerializedAmounts(
            labeled("100", "base-units", { asset: leftAsset, decimals: 7, symbol: "USDC" }),
            labeled("100", "base-units", { asset: rightAsset, decimals: 7, symbol: "USDC" }),
          ),
        "InvalidAmount",
      );
    }
  });

  it("agrees with sameAssetIdentity across every pair in the static registry", () => {
    for (const leftAsset of ASSETS) {
      const leftId = assetIdentity(leftAsset);
      for (const rightAsset of ASSETS) {
        const rightId = assetIdentity(rightAsset);
        const left = labeled("100", "base-units", {
          asset: leftId,
          decimals: leftAsset.decimals,
          symbol: leftAsset.symbol,
        });
        const right = labeled("100", "base-units", {
          asset: rightId,
          decimals: leftAsset.decimals,
          symbol: leftAsset.symbol,
        });
        if (sameAssetIdentity(leftId, rightId)) {
          expect(compareSerializedAmounts(left, right)).toBe(0);
        } else {
          expectCode(() => compareSerializedAmounts(left, right), "InvalidAmount");
        }
      }
    }
  });

  it("rejects conflicting decimals or symbols for the same asset identity", () => {
    expectCode(
      () =>
        compareSerializedAmounts(
          labeled("100", "base-units", { decimals: 6 }),
          labeled("100", "base-units", { decimals: 7 }),
        ),
      "InvalidDecimals",
    );
    expectCode(
      () =>
        compareSerializedAmounts(
          labeled("100", "base-units", { symbol: "USDC" }),
          labeled("100", "base-units", { symbol: "USDC.e" }),
        ),
      "InvalidAmount",
    );
  });

  it("rejects JavaScript numbers and never calls valueOf or toString traps", () => {
    let coerced = false;
    const trap = {
      valueOf() {
        coerced = true;
        return 1;
      },
      toString() {
        coerced = true;
        return "1";
      },
    };
    for (const bad of [
      0,
      1,
      1.5,
      NaN,
      Infinity,
      9_007_199_254_740_993,
      1n,
      true,
      null,
      undefined,
      [],
      {},
      trap,
    ]) {
      expectCode(
        () => parseSerializedAmount({ ...labeled("1"), amount: bad as string }),
        "InvalidAmount",
      );
    }
    expect(coerced).toBe(false);
  });

  it("rejects malformed amounts, units, decimals, symbols, prototypes, and asset identities", () => {
    for (const badBase of [
      "",
      "00",
      "01",
      "-1",
      "+1",
      "1.0",
      "1e6",
      " 1",
      "1 ",
      "1_000",
      "1".repeat(MAX_SERIALIZED_AMOUNT_CHARS + 1),
    ]) {
      expectCode(() => parseSerializedAmount(labeled(badBase, "base-units")), "InvalidAmount");
    }
    expectCode(
      () => parseSerializedAmount(labeled("1.1234567", "decimal")),
      "AmountNotRepresentable",
    );
    expectCode(() => parseSerializedAmount(labeled("1,234", "decimal")), "InvalidAmount");
    expectCode(
      () => parseSerializedAmount({ ...labeled("1"), unit: "wei" as unknown as "base-units" }),
      "InvalidAmount",
    );
    for (const badDecimals of [-1, MAX_DECIMALS + 1, 1.5, NaN, Infinity, "6", null, undefined]) {
      expectCode(
        () =>
          parseSerializedAmount({ ...labeled("1"), decimals: badDecimals as unknown as number }),
        "InvalidDecimals",
      );
    }
    for (const badSymbol of ["", " ", " USDC", "USDC ", "USD\nC", "A".repeat(65), 123, null]) {
      expectCode(
        () => parseSerializedAmount({ ...labeled("1"), symbol: badSymbol as unknown as string }),
        "InvalidAmount",
      );
    }
    for (const badContainer of [null, undefined, [], "100", 100]) {
      expectCode(
        () => parseSerializedAmount(badContainer as unknown as SerializedAmount),
        "InvalidAmount",
      );
    }
    // Inherited-only properties are ignored via own-property checks; `decimals` is validated first.
    expectCode(
      () => parseSerializedAmount(Object.create(labeled("1")) as SerializedAmount),
      "InvalidDecimals",
    );

    const badAssets: readonly unknown[] = [
      null,
      [],
      Object.create(BASE_USDC),
      { ...BASE_USDC, family: "solana" },
      { ...BASE_USDC, chain: "unknown-chain" },
      { ...BASE_USDC, chain: "stellar-testnet" },
      { ...BASE_USDC, representation: "wrapped" },
      { ...BASE_USDC, address: "0x0000000000000000000000000000000000000000" },
      { ...BASE_USDC, address: "0x1234" },
      { ...BASE_USDC, code: "USDC" },
      { ...BASE_USDC, issuer: G_ADDR },
      { ...STELLAR_USDC_MAIN, chain: "base" },
      { ...STELLAR_USDC_MAIN, address: BASE_USDC.address },
      { ...STELLAR_USDC_MAIN, code: "" },
      { ...STELLAR_USDC_MAIN, code: "THIRTEENCHARS" },
      { ...STELLAR_USDC_MAIN, code: "USD-C" },
      { ...STELLAR_USDC_MAIN, issuer: ZERO_ACCOUNT },
      { ...STELLAR_USDC_MAIN, issuer: C_ADDR },
      { ...STELLAR_USDC_MAIN, issuer: M_ADDR },
      { ...STELLAR_USDC_MAIN, issuer: "GA5ZYIIVYDX5GRF2BKEQD2Y47ZCPG3HX3PUUNPVQ5ZECB57MJG7RLVNV" },
    ];
    for (const badAsset of badAssets) {
      expectCode(
        () => parseSerializedAmount({ ...labeled("1"), asset: badAsset as AssetIdentity }),
        "InvalidAmount",
      );
    }
  });
});
