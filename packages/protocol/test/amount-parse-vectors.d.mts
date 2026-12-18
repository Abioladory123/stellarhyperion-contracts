export type AmountParseInputResult =
  { readonly status: "incomplete" } | { readonly status: "valid"; readonly amount: bigint };

export interface AmountParseApi {
  readonly parseUnits: (...args: unknown[]) => bigint;
  readonly parseAmountInput: (...args: unknown[]) => AmountParseInputResult;
  readonly parseSerializedAmount: (...args: unknown[]) => { readonly baseUnits: bigint };
  readonly compareSerializedAmounts: (...args: unknown[]) => -1 | 0 | 1;
  readonly HyperionProtocolError: new (...args: never[]) => Error & {
    readonly code: string;
    readonly recovery: string;
  };
}

export type AmountParseOutcome =
  | { readonly ok: true; readonly value: string }
  | {
      readonly ok: false;
      readonly isError: boolean;
      readonly isProtocolError: boolean;
      readonly name: string;
      readonly code: string | null;
      readonly recovery: string | null;
    };

export interface AmountParseResult {
  readonly id: string;
  readonly outcome: AmountParseOutcome;
}

export function runAmountParseVectors(api: AmountParseApi): AmountParseResult[];
export function assertStableAmountParseVectors(api: AmountParseApi): AmountParseResult[];
