import { describe, expect, it } from "vitest";
import { laneKey, parseLaneKey, type LaneKeyInput } from "../src/lanes.js";

const lane: LaneKeyInput = {
  network: "testnet",
  sourceChain: "stellar-testnet",
  sourceAsset: 'native:USDC:issuer:%:["a", "b"]',
  destinationChain: "base-sepolia",
  destinationAsset: "native:0x1234",
  provider: "cctp",
};

describe("canonical lane identities", () => {
  it("round trips exact field boundaries and distinguishes representations and issuers", () => {
    const key = laneKey(lane);
    expect(parseLaneKey(key)).toEqual(lane);
    expect(laneKey(parseLaneKey(key))).toBe(key);
    for (const change of [
      { sourceAsset: "its:USDC:issuer" },
      { sourceAsset: "native:USDC:other-issuer" },
      { destinationAsset: "its:0x1234" },
      { provider: "axelar-its" as const },
    ])
      expect(laneKey({ ...lane, ...change })).not.toBe(key);
  });

  it("keeps lane records from separate environments apart when display labels collide", () => {
    // Ethereum/Sepolia, Base/Base Sepolia and Arc/Arc testnet share an explorer label
    // across networks. With the same asset identities and provider on both sides, the
    // only thing separating these lane records is the canonical network and chain keys,
    // so the serialized keys must differ and each must parse back to its own record.
    const destinations = [
      ["ethereum", "sepolia"],
      ["base", "base-sepolia"],
      ["arc", "arc-testnet"],
    ] as const;
    for (const [mainnetDestination, testnetDestination] of destinations) {
      const mainnetLane: LaneKeyInput = {
        network: "mainnet",
        sourceChain: "stellar",
        sourceAsset: "native:USDC:issuer",
        destinationChain: mainnetDestination,
        destinationAsset: "native:0x1234",
        provider: "cctp",
      };
      const testnetLane: LaneKeyInput = {
        ...mainnetLane,
        network: "testnet",
        sourceChain: "stellar-testnet",
        destinationChain: testnetDestination,
      };
      const mainnetKey = laneKey(mainnetLane);
      const testnetKey = laneKey(testnetLane);
      expect(mainnetKey).not.toBe(testnetKey);
      expect(parseLaneKey(mainnetKey)).toEqual(mainnetLane);
      expect(parseLaneKey(testnetKey)).toEqual(testnetLane);

      // The wire form carries canonical keys, not display labels.
      const payload = (key: string): string[] =>
        JSON.parse(decodeURIComponent(key.slice("hyperion-lane:v1:".length))) as string[];
      expect(payload(mainnetKey)).toEqual([
        "mainnet",
        "stellar",
        "native:USDC:issuer",
        mainnetDestination,
        "native:0x1234",
        "cctp",
      ]);
      expect(payload(testnetKey)).toEqual([
        "testnet",
        "stellar-testnet",
        "native:USDC:issuer",
        testnetDestination,
        "native:0x1234",
        "cctp",
      ]);

      // Crossing the records over, mainnet chains in a testnet lane or the reverse,
      // is refused rather than silently relabelled.
      expect(() => laneKey({ ...mainnetLane, network: "testnet" })).toThrow(/selected network/);
      expect(() => laneKey({ ...testnetLane, network: "mainnet" })).toThrow(/selected network/);
    }
  });

  it("rejects chain, network and provider combinations unavailable for execution", () => {
    for (const invalid of [
      { network: "unknown" },
      { sourceChain: "unknown" },
      { sourceChain: "stellar" },
      { destinationChain: "stellar-testnet" },
      { provider: "unknown" },
      { sourceChain: "local" },
      { sourceAsset: "" },
      { sourceAsset: undefined },
    ])
      expect(() => laneKey({ ...lane, ...invalid } as LaneKeyInput)).toThrow(RangeError);
    expect(() =>
      laneKey({
        ...lane,
        network: "mainnet",
        sourceChain: "arc",
        destinationChain: "ethereum",
        provider: "axelar-its",
      }),
    ).toThrow(/provider is unavailable/);
  });

  it("rejects malformed, oversized and unsupported serialized inputs", () => {
    for (const key of [
      "unknown:v1:x",
      "hyperion-lane:v1:%",
      "hyperion-lane:v1:" + "x".repeat(20_000),
      "hyperion-lane:v1:" + encodeURIComponent(JSON.stringify(["testnet", 1])),
      "hyperion-lane:v1:" + encodeURIComponent(JSON.stringify(["testnet"])),
    ])
      expect(() => parseLaneKey(key)).toThrow(RangeError);
  });
});
