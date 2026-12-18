/**
 * JSON-safe exact comparison of labeled serialized amounts.
 *
 * Lives beside `amounts.ts` rather than inside it so `amounts.ts` remains a pure arithmetic leaf
 * with no runtime dependency outside `errors.ts` (enforced by `test/amounts.rational-oracle.test.ts`).
 *
 * Every input is validated at runtime against the same chain, address, and asset-identity rules the
 * rest of the package uses, and amounts are decoded straight to `bigint` without ever touching a
 * JavaScript `number`. Two inputs that share a symbol and decimals still fail to compare when their
 * chain, representation, EVM address, or Stellar issuer differs.
 */
import { AddressKind, tryParseStellarAddress } from "./addresses.js";
import { MAX_DECIMALS, parseUnits } from "./amounts.js";
import type { Hex } from "./bytes.js";
import { chain, isChainKey } from "./chains.js";
import { fail } from "./errors.js";
import { assetIdentityKey, sameAssetIdentity, type AssetIdentity } from "./registry/assets.js";

/** Maximum character length accepted for a serialized amount string before parsing. */
export const MAX_SERIALIZED_AMOUNT_CHARS = 256;

const MAX_SYMBOL_CHARS = 64;
const CANONICAL_BASE_UNITS = /^(0|[1-9][0-9]*)$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ZERO_EVM_ADDRESS = /^0x0{40}$/;
const STELLAR_ASSET_CODE = /^[a-zA-Z0-9]{1,12}$/;

/** Explicit interpretation of `SerializedAmount.amount`. */
export type SerializedAmountUnit = "base-units" | "decimal";

/** Ordering result following JavaScript comparator convention (`Array.prototype.sort`). */
export type AmountComparison = -1 | 0 | 1;

/**
 * A JSON-serializable amount carrying both its unit interpretation and its full asset identity.
 *
 * `amount` must be a string rather than a JSON number so integers above `2^53 - 1` (including
 * `uint128` and `uint256` token balances) survive `JSON.parse` without rounding.
 */
export interface SerializedAmount {
  /** Exact unsigned amount encoded as a string: canonical integer base units or decimal text. */
  readonly amount: string;
  /** Whether `amount` is already in base units or written as a decimal string at `decimals`. */
  readonly unit: SerializedAmountUnit;
  /** Canonical on-chain asset identity; symbol and decimals alone never identify an asset. */
  readonly asset: AssetIdentity;
  /** Token precision in `[0, MAX_DECIMALS]`. */
  readonly decimals: number;
  /** Non-empty ticker label (for example `"USDC"`), checked for agreement on both sides. */
  readonly symbol: string;
}

/** Validated serialized amount normalized to unsigned base units. */
export interface ParsedSerializedAmount {
  readonly baseUnits: bigint;
  readonly asset: AssetIdentity;
  readonly decimals: number;
  readonly symbol: string;
}

function ownProperty(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function assertObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail("InvalidAmount", `${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseAssetIdentity(input: unknown, label: string): AssetIdentity {
  const value = assertObject(input, label);
  const family = ownProperty(value, "family");
  const chainKey = ownProperty(value, "chain");
  const representation = ownProperty(value, "representation");

  if (
    typeof chainKey !== "string" ||
    !isChainKey(chainKey) ||
    (representation !== "native" && representation !== "its")
  ) {
    fail("InvalidAmount", `${label} has an invalid chain or representation`);
  }

  if (family === "evm") {
    if (chain(chainKey).family !== "evm") {
      fail("InvalidAmount", `${label} pairs an evm family with non-evm chain "${chainKey}"`);
    }
    if (ownProperty(value, "code") !== undefined || ownProperty(value, "issuer") !== undefined) {
      fail("InvalidAmount", `${label} must not carry Stellar fields on an evm identity`);
    }
    const address = ownProperty(value, "address");
    if (
      typeof address !== "string" ||
      !EVM_ADDRESS.test(address) ||
      ZERO_EVM_ADDRESS.test(address)
    ) {
      fail("InvalidAmount", `${label}.address must be a non-zero 20-byte hex address`);
    }
    return { chain: chainKey, representation, family: "evm", address: address as Hex };
  }

  if (family === "stellar") {
    if (chain(chainKey).family !== "stellar") {
      fail("InvalidAmount", `${label} pairs a stellar family with non-stellar chain "${chainKey}"`);
    }
    if (ownProperty(value, "address") !== undefined) {
      fail("InvalidAmount", `${label} must not carry an address field on a stellar identity`);
    }
    const code = ownProperty(value, "code");
    const issuer = ownProperty(value, "issuer");
    if (typeof code !== "string" || !STELLAR_ASSET_CODE.test(code)) {
      fail("InvalidAmount", `${label}.code must be 1 to 12 ASCII alphanumeric characters`);
    }
    if (typeof issuer !== "string") {
      fail("InvalidAmount", `${label}.issuer must be a Stellar G-account address`);
    }
    const parsedIssuer = tryParseStellarAddress(issuer);
    if (!parsedIssuer.ok || parsedIssuer.parts.kind !== AddressKind.Account) {
      fail("InvalidAmount", `${label}.issuer must be a valid Stellar G-account address`);
    }
    return { chain: chainKey, representation, family: "stellar", code, issuer };
  }

  fail("InvalidAmount", `${label}.family must be "evm" or "stellar"`);
}

/**
 * Validate a labeled JSON-serializable amount and decode it to exact `bigint` base units.
 *
 * Refuses JavaScript numbers, booleans, leading zeros in `"base-units"`, whitespace, signs,
 * exponents, missing or malformed asset identities, and oversized strings.
 */
export function parseSerializedAmount(
  input: SerializedAmount,
  label = "amount",
): ParsedSerializedAmount {
  const record = assertObject(input, label);

  const decimals = ownProperty(record, "decimals");
  if (
    typeof decimals !== "number" ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_DECIMALS
  ) {
    fail(
      "InvalidDecimals",
      `${label}.decimals must be an integer between 0 and ${String(MAX_DECIMALS)}`,
    );
  }

  const symbol = ownProperty(record, "symbol");
  if (
    typeof symbol !== "string" ||
    symbol.length === 0 ||
    symbol.length > MAX_SYMBOL_CHARS ||
    symbol.trim() !== symbol ||
    hasControlChar(symbol)
  ) {
    fail(
      "InvalidAmount",
      `${label}.symbol must be a trimmed non-empty string of at most ${String(MAX_SYMBOL_CHARS)} characters`,
    );
  }

  const asset = parseAssetIdentity(ownProperty(record, "asset"), `${label}.asset`);

  const unit = ownProperty(record, "unit");
  if (unit !== "base-units" && unit !== "decimal") {
    fail("InvalidAmount", `${label}.unit must be "base-units" or "decimal"`);
  }

  const rawAmount = ownProperty(record, "amount");
  if (typeof rawAmount !== "string") {
    fail("InvalidAmount", `${label}.amount must be a string, never a number`);
  }
  if (rawAmount.length === 0 || rawAmount.length > MAX_SERIALIZED_AMOUNT_CHARS) {
    fail(
      "InvalidAmount",
      `${label}.amount must be between 1 and ${String(MAX_SERIALIZED_AMOUNT_CHARS)} characters`,
    );
  }

  let baseUnits: bigint;
  if (unit === "base-units") {
    if (!CANONICAL_BASE_UNITS.test(rawAmount)) {
      fail("InvalidAmount", `${label}.amount must be a canonical unsigned integer string`);
    }
    baseUnits = BigInt(rawAmount);
  } else {
    baseUnits = parseUnits(rawAmount, decimals);
  }

  return { baseUnits, asset, decimals, symbol };
}

/**
 * Compare two properly labeled serialized amounts without coercing to JavaScript numbers.
 *
 * Returns `-1` when `left < right`, `0` when `left === right`, and `1` when `left > right`.
 * Both `"base-units"` and `"decimal"` forms may be compared once normalized to the same asset's
 * base units. Rejects inputs whose asset identities differ even when `symbol` and `decimals`
 * match, as well as conflicting `decimals` or `symbol` labels for the same asset identity.
 */
export function compareSerializedAmounts(
  left: SerializedAmount,
  right: SerializedAmount,
): AmountComparison {
  const parsedLeft = parseSerializedAmount(left, "left");
  const parsedRight = parseSerializedAmount(right, "right");

  if (!sameAssetIdentity(parsedLeft.asset, parsedRight.asset)) {
    fail(
      "InvalidAmount",
      `cannot compare amounts of different assets: ${assetIdentityKey(parsedLeft.asset)} vs ${assetIdentityKey(parsedRight.asset)}`,
    );
  }
  if (parsedLeft.decimals !== parsedRight.decimals) {
    fail(
      "InvalidDecimals",
      `conflicting decimals for the same asset: ${String(parsedLeft.decimals)} vs ${String(parsedRight.decimals)}`,
    );
  }
  if (parsedLeft.symbol !== parsedRight.symbol) {
    fail(
      "InvalidAmount",
      `conflicting symbols for the same asset: "${parsedLeft.symbol}" vs "${parsedRight.symbol}"`,
    );
  }

  if (parsedLeft.baseUnits < parsedRight.baseUnits) return -1;
  if (parsedLeft.baseUnits > parsedRight.baseUnits) return 1;
  return 0;
}
