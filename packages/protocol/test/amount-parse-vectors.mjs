/**
 * Runtime-neutral amount parsing vectors and outcome runner.
 *
 * Pure ESM with no Node-only APIs so the exact same module runs inside Node 20/22/24, Vitest,
 * Bun, Deno, and a Vite-bundled browser fixture. Outcomes deliberately exclude `error.message`
 * wording because tests must assert stable error codes and recovery classes rather than engine-
 * specific exception text.
 */

const BASE_USDC = {
  family: "evm",
  chain: "base",
  representation: "native",
  address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

const ETH_USDC = {
  family: "evm",
  chain: "ethereum",
  representation: "native",
  address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
};

const ok = (value) => ({ ok: true, value });
const err = (code, recovery) => ({
  ok: false,
  isError: true,
  isProtocolError: true,
  name: "HyperionProtocolError",
  code,
  recovery,
});

export function buildAmountParseVectors() {
  return [
    // Valid parseUnits boundaries
    { id: "parseUnits:zero-0", fn: "parseUnits", args: ["0", 0], expected: ok("0") },
    { id: "parseUnits:unit-6", fn: "parseUnits", args: ["1", 6], expected: ok("1000000") },
    { id: "parseUnits:unit-7", fn: "parseUnits", args: ["1", 7], expected: ok("10000000") },
    { id: "parseUnits:quantum-7", fn: "parseUnits", args: ["0.0000001", 7], expected: ok("1") },
    { id: "parseUnits:leading-dot", fn: "parseUnits", args: [".5", 6], expected: ok("500000") },
    { id: "parseUnits:trailing-dot", fn: "parseUnits", args: ["1.", 6], expected: ok("1000000") },
    {
      id: "parseUnits:past-safe-int",
      fn: "parseUnits",
      args: ["9007199254740993", 0],
      expected: ok("9007199254740993"),
    },
    {
      id: "parseUnits:max-uint256-38",
      fn: "parseUnits",
      args: ["1157920892373161954235709850086879078532.69984665640564039457584007913129639935", 38],
      expected: ok(
        "115792089237316195423570985008687907853269984665640564039457584007913129639935",
      ),
    },

    // Invalid parseUnits syntax
    {
      id: "parseUnits:empty",
      fn: "parseUnits",
      args: ["", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:bare-dot",
      fn: "parseUnits",
      args: [".", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:double-dot",
      fn: "parseUnits",
      args: ["1.2.3", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:negative",
      fn: "parseUnits",
      args: ["-1", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:negative-zero",
      fn: "parseUnits",
      args: ["-0", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:plus-sign",
      fn: "parseUnits",
      args: ["+1", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:exponent-lower",
      fn: "parseUnits",
      args: ["1e6", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:exponent-upper",
      fn: "parseUnits",
      args: ["1E-2", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:leading-space",
      fn: "parseUnits",
      args: [" 1", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:trailing-space",
      fn: "parseUnits",
      args: ["1 ", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:comma",
      fn: "parseUnits",
      args: ["1,234", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:hex",
      fn: "parseUnits",
      args: ["0x10", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:binary",
      fn: "parseUnits",
      args: ["0b10", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:octal",
      fn: "parseUnits",
      args: ["0o10", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:NaN-text",
      fn: "parseUnits",
      args: ["NaN", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:Infinity-text",
      fn: "parseUnits",
      args: ["Infinity", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:arabic-digits",
      fn: "parseUnits",
      args: ["\u0661\u0662\u0663", 7],
      expected: err("InvalidAmount", "user_correctable"),
    },

    // Excess precision
    {
      id: "parseUnits:excess-0",
      fn: "parseUnits",
      args: ["1.0", 0],
      expected: err("AmountNotRepresentable", "user_correctable"),
    },
    {
      id: "parseUnits:excess-6",
      fn: "parseUnits",
      args: ["0.0000001", 6],
      expected: err("AmountNotRepresentable", "user_correctable"),
    },
    {
      id: "parseUnits:excess-7",
      fn: "parseUnits",
      args: ["1.12345678", 7],
      expected: err("AmountNotRepresentable", "user_correctable"),
    },
    {
      id: "parseUnits:excess-38",
      fn: "parseUnits",
      args: [`0.${"0".repeat(38)}1`, 38],
      expected: err("AmountNotRepresentable", "user_correctable"),
    },

    // Non-string runtime inputs (must produce InvalidAmount, never engine TypeError)
    {
      id: "parseUnits:number",
      fn: "parseUnits",
      args: [123, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:null",
      fn: "parseUnits",
      args: [null, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:undefined",
      fn: "parseUnits",
      args: [undefined, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:bigint",
      fn: "parseUnits",
      args: [123n, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:symbol",
      fn: "parseUnits",
      args: [Symbol("x"), 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseUnits:null-proto",
      fn: "parseUnits",
      args: [Object.create(null), 6],
      expected: err("InvalidAmount", "user_correctable"),
    },

    // Invalid decimals
    {
      id: "parseUnits:dec-neg",
      fn: "parseUnits",
      args: ["1", -1],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-over",
      fn: "parseUnits",
      args: ["1", 39],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-float",
      fn: "parseUnits",
      args: ["1", 1.5],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-nan",
      fn: "parseUnits",
      args: ["1", NaN],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-inf",
      fn: "parseUnits",
      args: ["1", Infinity],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-string",
      fn: "parseUnits",
      args: ["1", "6"],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-bigint",
      fn: "parseUnits",
      args: ["1", 6n],
      expected: err("InvalidDecimals", "operator_action"),
    },
    {
      id: "parseUnits:dec-symbol",
      fn: "parseUnits",
      args: ["1", Symbol("d")],
      expected: err("InvalidDecimals", "operator_action"),
    },

    // parseAmountInput
    {
      id: "parseAmountInput:grouped-spaces",
      fn: "parseAmountInput",
      args: ["  1 234.50  ", 6],
      expected: ok("1234500000"),
    },
    {
      id: "parseAmountInput:nbsp-nnbsp",
      fn: "parseAmountInput",
      args: ["1\u00a0234\u202f567.89", 6],
      expected: ok("1234567890000"),
    },
    {
      id: "parseAmountInput:underscore-apostrophe",
      fn: "parseAmountInput",
      args: ["1_000'000", 6],
      expected: ok("1000000000000"),
    },
    {
      id: "parseAmountInput:comma",
      fn: "parseAmountInput",
      args: ["1,234", 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseAmountInput:whitespace-only",
      fn: "parseAmountInput",
      args: ["   ", 6],
      expected: ok("incomplete"),
    },
    {
      id: "parseAmountInput:excess",
      fn: "parseAmountInput",
      args: [" 1.1234567 ", 6],
      expected: err("AmountNotRepresentable", "user_correctable"),
    },
    {
      id: "parseAmountInput:null",
      fn: "parseAmountInput",
      args: [null, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseAmountInput:number",
      fn: "parseAmountInput",
      args: [42, 6],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "parseAmountInput:dec-precedence",
      fn: "parseAmountInput",
      args: [null, 39],
      expected: err("InvalidDecimals", "operator_action"),
    },

    // parseSerializedAmount & compareSerializedAmounts
    {
      id: "compare:same-asset-mixed",
      fn: "compareSerializedAmounts",
      args: [
        { amount: "1000000", unit: "base-units", asset: BASE_USDC, decimals: 6, symbol: "USDC" },
        { amount: "1.0", unit: "decimal", asset: BASE_USDC, decimals: 6, symbol: "USDC" },
      ],
      expected: ok("0"),
    },
    {
      id: "compare:number-rejected",
      fn: "parseSerializedAmount",
      args: [
        { amount: 1000000, unit: "base-units", asset: BASE_USDC, decimals: 6, symbol: "USDC" },
      ],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "compare:different-asset",
      fn: "compareSerializedAmounts",
      args: [
        { amount: "1", unit: "base-units", asset: BASE_USDC, decimals: 6, symbol: "USDC" },
        { amount: "1", unit: "base-units", asset: ETH_USDC, decimals: 6, symbol: "USDC" },
      ],
      expected: err("InvalidAmount", "user_correctable"),
    },
    {
      id: "compare:conflicting-decimals",
      fn: "compareSerializedAmounts",
      args: [
        { amount: "1", unit: "base-units", asset: BASE_USDC, decimals: 6, symbol: "USDC" },
        { amount: "1", unit: "base-units", asset: BASE_USDC, decimals: 7, symbol: "USDC" },
      ],
      expected: err("InvalidDecimals", "operator_action"),
    },
  ];
}

export function runAmountParseVectors(api) {
  const vectors = buildAmountParseVectors();
  return vectors.map((vector) => {
    try {
      const target = api[vector.fn];
      const result = target(...vector.args);
      let value;
      if (vector.fn === "parseSerializedAmount") {
        value = result.baseUnits.toString();
      } else if (vector.fn === "parseAmountInput") {
        value = result.status === "valid" ? result.amount.toString() : result.status;
      } else {
        value = String(result);
      }
      return { id: vector.id, outcome: { ok: true, value } };
    } catch (error) {
      const isProtocolError = error instanceof api.HyperionProtocolError;
      return {
        id: vector.id,
        outcome: {
          ok: false,
          isError: error instanceof Error,
          isProtocolError,
          name: error instanceof Error ? error.name : typeof error,
          code: isProtocolError ? error.code : null,
          recovery: isProtocolError ? error.recovery : null,
        },
      };
    }
  });
}

export function assertStableAmountParseVectors(api) {
  const vectors = buildAmountParseVectors();
  const actual = runAmountParseVectors(api);
  const failures = [];
  for (let index = 0; index < vectors.length; index += 1) {
    const vector = vectors[index];
    const observed = actual[index];
    if (JSON.stringify(observed.outcome) !== JSON.stringify(vector.expected)) {
      failures.push(
        `${vector.id}: expected ${JSON.stringify(vector.expected)}, got ${JSON.stringify(observed.outcome)}`,
      );
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `Amount parse runtime mismatches (${failures.length}):\n${failures.join("\n")}`,
    );
  }
  return actual;
}
