/**
 * Byte handling, kept in one place so the codecs below read like the Solidity they mirror.
 *
 * Everything here works on `Uint8Array` and hex strings, with no dependency on Node's `Buffer`,
 * because this package is imported by a browser bundle as often as by a server.
 */

/** A hex string with the prefix, which is what viem, ethers and every JSON RPC endpoint expect. */
export type Hex = `0x${string}`;

/**
 * Stable categories for byte conversion failures.
 *
 * Callers that need to branch on why a conversion failed can use these codes instead of matching
 * the human-readable error message. The categories cover bad length arguments, length overflow,
 * malformed hex spelling, size budgets, integer width and overflow, ASCII spelling and slices.
 */
export type ByteConversionErrorCode =
  | "invalidLength"
  | "lengthOverflow"
  | "oddLength"
  | "invalidHex"
  | "limitExceeded"
  | "invalidLimit"
  | "negativeValue"
  | "overflow"
  | "invalidWidth"
  | "notAscii"
  | "sliceOutOfBounds";

/**
 * A byte conversion failure with a typed code.
 *
 * It extends `RangeError`, so existing callers that catch `RangeError` or match the error text
 * keep working unchanged.
 */
export class ByteConversionError extends RangeError {
  readonly code: ByteConversionErrorCode;

  constructor(code: ByteConversionErrorCode, message: string) {
    super(message);
    this.name = "ByteConversionError";
    this.code = code;
  }
}

/** A value or a typed conversion failure, returned by the optional `try*` wrappers. */
export type ByteConversionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ByteConversionError };

/** Whether an unknown value is a typed byte conversion failure. */
export function isByteConversionError(value: unknown): value is ByteConversionError {
  return value instanceof ByteConversionError;
}

function attempt<T>(run: () => T): ByteConversionResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    if (error instanceof ByteConversionError) {
      return { ok: false, error };
    }
    throw error;
  }
}

/** Length of the prefixed hex string produced for a given number of bytes. */
export function toHexLength(byteLength: number): number {
  if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
    throw new ByteConversionError(
      "invalidLength",
      "byteLength must be a non-negative safe integer",
    );
  }
  const length = byteLength * 2 + 2;
  if (!Number.isSafeInteger(length)) {
    throw new ByteConversionError("lengthOverflow", "hex length exceeds the safe integer range");
  }
  return length;
}

/** Typed result wrapper for `toHexLength`; never throws for byte conversion failures. */
export function tryToHexLength(byteLength: number): ByteConversionResult<number> {
  return attempt(() => toHexLength(byteLength));
}

/** A byte array as lowercase prefixed hex. */
export function toHex(bytes: Uint8Array): Hex {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return `0x${out}`;
}

/** Options for `formatGroupedHex`. Both counts are in bytes, not hex digits. */
export interface GroupedHexOptions {
  /** Bytes per group. Defaults to 4, so each group is eight hex digits. */
  bytesPerGroup?: number;
  /**
   * Show at most this many bytes, counting the rest in the suffix instead of showing them.
   * Leave it out to show every byte.
   */
  maxBytes?: number;
}

/**
 * Hex grouped for a human reading a log line, which is the only job this has.
 *
 * Display only. The separators and the truncation suffix mean the result is not an encoding,
 * and nothing should parse it back or put it on chain; `toHex` stays the canonical form.
 * Without `maxBytes` every byte is shown, in order, so stripping the prefix and the separators
 * gives back exactly `toHex(bytes)`. With it, the cut is explicit: the suffix says how many
 * bytes were left out, so a shortened line can never pass for the whole value.
 */
export function formatGroupedHex(bytes: Uint8Array, options: GroupedHexOptions = {}): string {
  const bytesPerGroup = options.bytesPerGroup ?? 4;
  if (!Number.isSafeInteger(bytesPerGroup) || bytesPerGroup < 1) {
    throw new ByteConversionError("invalidLength", "bytesPerGroup must be a positive safe integer");
  }
  const maxBytes = options.maxBytes;
  if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)) {
    throw new ByteConversionError("invalidLimit", "maxBytes must be a non-negative safe integer");
  }
  const shown = maxBytes === undefined ? bytes.length : Math.min(maxBytes, bytes.length);
  const groups: string[] = [];
  for (let start = 0; start < shown; start += bytesPerGroup) {
    const end = Math.min(start + bytesPerGroup, shown);
    groups.push(toHex(bytes.subarray(start, end)).slice(2));
  }
  const grouped = `0x${groups.join(" ")}`;
  const remaining = bytes.length - shown;
  if (remaining === 0) return grouped;
  return `${grouped} … (+${String(remaining)} more ${remaining === 1 ? "byte" : "bytes"})`;
}

/** Typed result wrapper for `formatGroupedHex`; never throws for byte conversion failures. */
export function tryFormatGroupedHex(
  bytes: Uint8Array,
  options: GroupedHexOptions = {},
): ByteConversionResult<string> {
  return attempt(() => formatGroupedHex(bytes, options));
}

interface HexBodyAndLength {
  readonly body: string;
  readonly length: number;
}

function parseHexByte(pair: string): number {
  if (!/^[0-9a-fA-F]{2}$/.test(pair)) {
    throw new ByteConversionError("invalidHex", `${pair} is not a hex byte`);
  }
  return Number.parseInt(pair, 16);
}

function hexBodyAndLength(value: string, maxBytes?: number): HexBodyAndLength {
  const body = value.startsWith("0x") || value.startsWith("0X") ? value.slice(2) : value;
  if (body.length % 2 !== 0) {
    throw new ByteConversionError(
      "oddLength",
      `hex needs an even number of digits, got ${String(body.length)}`,
    );
  }
  const length = body.length / 2;
  if (maxBytes !== undefined) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
      throw new ByteConversionError("invalidLimit", "maxBytes must be a non-negative safe integer");
    }
    if (length > maxBytes) {
      throw new ByteConversionError(
        "limitExceeded",
        `hex input is ${String(length)} bytes, over the ${String(maxBytes)} byte input limit`,
      );
    }
  }
  return { body, length };
}

/**
 * Hex back to bytes, with or without the prefix, refusing anything that is not even length.
 *
 * Pass `maxBytes` when the input is somebody else's: the budget is checked before the output
 * array is allocated, so an enormous string fails instead of becoming an enormous `Uint8Array`.
 * The public message parsers in this package do that for you; this argument only exists for
 * callers reading a string directly.
 */
export function fromHex(value: string, maxBytes?: number): Uint8Array {
  const { body, length } = hexBodyAndLength(value, maxBytes);
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = parseHexByte(body.slice(i * 2, i * 2 + 2));
  }
  return out;
}

/** Typed result wrapper for `fromHex`; never throws for byte conversion failures. */
export function tryFromHex(value: string, maxBytes?: number): ByteConversionResult<Uint8Array> {
  return attempt(() => fromHex(value, maxBytes));
}

/** Expected byte length of valid hex input, with the same prefix and limit rules as `fromHex`. */
export function fromHexLength(value: string, maxBytes?: number): number {
  const { body, length } = hexBodyAndLength(value, maxBytes);
  for (let i = 0; i < length; i += 1) {
    parseHexByte(body.slice(i * 2, i * 2 + 2));
  }
  return length;
}

/** Typed result wrapper for `fromHexLength`; never throws for byte conversion failures. */
export function tryFromHexLength(value: string, maxBytes?: number): ByteConversionResult<number> {
  return attempt(() => fromHexLength(value, maxBytes));
}

/** Glue byte arrays together, which is what `abi.encodePacked` does on the other side. */
export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Total byte length produced by `concatBytes`, without allocating the joined array. */
export function concatBytesLength(...parts: readonly Uint8Array[]): number {
  let total = 0;
  for (const part of parts) {
    total += part.length;
    if (!Number.isSafeInteger(total)) {
      throw new ByteConversionError(
        "lengthOverflow",
        "concatenated byte length exceeds the safe integer range",
      );
    }
  }
  return total;
}

/** Typed result wrapper for `concatBytesLength`; never throws for byte conversion failures. */
export function tryConcatBytesLength(
  ...parts: readonly Uint8Array[]
): ByteConversionResult<number> {
  return attempt(() => concatBytesLength(...parts));
}

/** Constant time is not the point here; these are public wire formats, not secrets. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Big endian, because every integer Hyperion puts on a wire is big endian. */
export function bytesToBigInt(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

/**
 * A big endian fixed width integer.
 *
 * Refuses a value that does not fit rather than silently truncating, which is the mistake that
 * turns a muxed sub account id into somebody else's sub account id.
 */
export function bigIntToBytes(value: bigint, length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new ByteConversionError(
      "invalidWidth",
      `byte width must be a non-negative safe integer, got ${String(length)}`,
    );
  }
  if (value < 0n) {
    throw new ByteConversionError("negativeValue", "negative values have no place on this wire");
  }
  const out = new Uint8Array(length);
  let remaining = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    out[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  if (remaining !== 0n) {
    throw new ByteConversionError(
      "overflow",
      `${value.toString()} does not fit in ${String(length)} bytes`,
    );
  }
  return out;
}

/** Typed result wrapper for `bigIntToBytes`; never throws for byte conversion failures. */
export function tryBigIntToBytes(value: bigint, length: number): ByteConversionResult<Uint8Array> {
  return attempt(() => bigIntToBytes(value, length));
}

/** Expected output length of `bigIntToBytes`, after verifying that the value fits. */
export function bigIntToBytesLength(value: bigint, length: number): number {
  if (value < 0n) {
    throw new ByteConversionError("negativeValue", "negative values have no place on this wire");
  }
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new ByteConversionError("invalidWidth", "length must be a non-negative safe integer");
  }
  let remaining = value;
  for (let i = 0; i < length && remaining !== 0n; i += 1) {
    remaining >>= 8n;
  }
  if (remaining !== 0n) {
    throw new ByteConversionError(
      "overflow",
      `${value.toString()} does not fit in ${String(length)} bytes`,
    );
  }
  return length;
}

/** Typed result wrapper for `bigIntToBytesLength`; never throws for byte conversion failures. */
export function tryBigIntToBytesLength(
  value: bigint,
  length: number,
): ByteConversionResult<number> {
  return attempt(() => bigIntToBytesLength(value, length));
}

/** ASCII to bytes. Strkeys are base32, so every character is one byte and stays one byte. */
export function asciiToBytes(value: string): Uint8Array {
  const out = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x7f) throw new ByteConversionError("notAscii", `${value} is not ASCII`);
    out[i] = code;
  }
  return out;
}

/** Typed result wrapper for `asciiToBytes`; never throws for byte conversion failures. */
export function tryAsciiToBytes(value: string): ByteConversionResult<Uint8Array> {
  return attempt(() => asciiToBytes(value));
}

/** Expected byte length of ASCII input, rejecting characters `asciiToBytes` cannot encode. */
export function asciiToBytesLength(value: string): number {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) {
      throw new ByteConversionError("notAscii", `${value} is not ASCII`);
    }
  }
  return value.length;
}

/** Typed result wrapper for `asciiToBytesLength`; never throws for byte conversion failures. */
export function tryAsciiToBytesLength(value: string): ByteConversionResult<number> {
  return attempt(() => asciiToBytesLength(value));
}

/** Bytes back to ASCII. */
export function bytesToAscii(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

/**
 * A slice that copies, so a caller cannot reach back into the buffer it came from, and that
 * refuses a range the buffer does not contain.
 *
 * `Uint8Array.prototype.slice` clamps silently, which in a wire format decoder means a message
 * three bytes short yields a recipient three bytes short instead of an error. Everything in this
 * package reads fixed offsets out of somebody else's bytes, so the clamp is the wrong default
 * here and the throw is the point.
 */
export function slice(bytes: Uint8Array, start: number, end: number): Uint8Array {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    throw new ByteConversionError(
      "invalidLength",
      `slice [${String(start)}, ${String(end)}) is not a range`,
    );
  }
  if (end > bytes.length) {
    throw new ByteConversionError(
      "sliceOutOfBounds",
      `slice [${String(start)}, ${String(end)}) runs past ${String(bytes.length)} bytes`,
    );
  }
  return bytes.slice(start, end);
}

/** Typed result wrapper for `slice`; never throws for byte conversion failures. */
export function trySlice(
  bytes: Uint8Array,
  start: number,
  end: number,
): ByteConversionResult<Uint8Array> {
  return attempt(() => slice(bytes, start, end));
}
