import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  STATUS_CODES,
  buildDependencyGraph,
  compareRegistry,
  loadRegistry,
  verifyLiveEndpoint,
} from "../verify-registry.mjs";

const commit = "5d57a1ee944e28f0a06539b7225cf93d729f77d1";
const chain = {
  networkPassphrase: "Case Sensitive Network",
  axelarName: "Stellar-Testnet",
  cctpDomain: 27,
};
const issuer = "G" + "A".repeat(55);
const assets = ["native", "its"].map((representation) => ({
  family: "stellar",
  chain: "stellar-testnet",
  representation,
  code: "USDC",
  issuer: representation === "native" ? issuer : "G" + "B".repeat(55),
  symbol: "USDC",
  decimals: 7,
  confirmed: true,
  source: "primary",
}));
const rails = {
  confirmed: true,
  source: "primary",
  cctp: { tokenMessengerV2: "0x" + "a".repeat(40) },
  axelar: {
    interchainTokenService: "C" + "A".repeat(55),
    chainName: "Stellar-Testnet",
    gasService: "C" + "B".repeat(55),
  },
};
const identity = ({ family, chain, representation, code, issuer }) => ({
  family,
  chain,
  representation,
  code,
  issuer,
});
const selected = {
  commit,
  sourceSha256: "a".repeat(64),
  registry: {
    chainByKey: () => chain,
    assetsOn: () => assets,
    railContracts: () => rails,
    assetIdentity: identity,
    assetIdentityKey: (v) => JSON.stringify(v),
  },
};
const snapshot = () => ({
  network: "stellar-testnet",
  networkPassphrase: chain.networkPassphrase,
  axelarName: chain.axelarName,
  cctpDomain: 27,
  tokens: assets.map((asset) => ({ ...asset })),
  providers: { cctp: { ...rails.cctp }, "axelar-its": { ...rails.axelar } },
});
test("provider metadata is compared and symbol-sharing representations remain distinct", () => {
  const report = compareRegistry(snapshot(), "stellar-testnet", selected);
  assert.equal(report.healthy, true);
  assert.equal(
    report.results.filter((r) => r.field.startsWith("provider.")).length,
    4,
  );
  assert.equal(
    report.results.filter((r) => r.field.endsWith(".decimals")).length,
    2,
  );
  const live = snapshot();
  live.providers["axelar-its"].interchainTokenService = "C" + "Z".repeat(55);
  assert.equal(
    compareRegistry(live, "stellar-testnet", selected).counts.drift,
    1,
  );
});
test("case-sensitive Stellar addresses, issuers, chain names and passphrases cannot pass drift", () => {
  const live = snapshot();
  live.networkPassphrase = live.networkPassphrase.toLowerCase();
  live.providers["axelar-its"].chainName =
    live.providers["axelar-its"].chainName.toLowerCase();
  live.providers["axelar-its"].interchainTokenService =
    live.providers["axelar-its"].interchainTokenService.toLowerCase();
  live.tokens[0].issuer = issuer.toLowerCase();
  const report = compareRegistry(live, "stellar-testnet", selected);
  assert.equal(report.healthy, false);
  assert.equal(report.counts.drift, 3);
  assert.ok(report.counts.unknown > 0);
});
test("unknown and inferred observations are not a healthy ready report", () => {
  const unknown = compareRegistry(
    { network: "stellar-testnet" },
    "stellar-testnet",
    selected,
  );
  assert.equal(unknown.healthy, false);
  assert.ok(unknown.counts.unknown > 0);
  const inferred = {
    ...selected,
    registry: {
      ...selected.registry,
      railContracts: () => ({ ...rails, confirmed: false }),
    },
  };
  assert.equal(
    compareRegistry(snapshot(), "stellar-testnet", inferred).healthy,
    false,
  );
});
test("snapshot identity ambiguity and old symbol-keyed observation shape are rejected", () => {
  const live = snapshot();
  live.tokens.push({ ...live.tokens[0] });
  assert.throws(
    () => compareRegistry(live, "stellar-testnet", selected),
    /ambiguous/,
  );
  assert.throws(
    () =>
      compareRegistry(
        { ...snapshot(), tokens: { USDC: assets[0] } },
        "stellar-testnet",
        selected,
      ),
    /array/,
  );
});
test("selected revision must be an exact commit, and extraction uses that committed source", async () => {
  await assert.rejects(loadRegistry("git:HEAD"), /full 40-character/);
  await assert.rejects(loadRegistry("git:" + "0".repeat(40)));
  const root = new URL("../../..", import.meta.url).pathname;
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const actual = await loadRegistry(`git:${head}`);
  try {
    assert.equal(actual.commit, head);
    assert.match(actual.sourceSha256, /^[a-f0-9]{64}$/);
    assert.equal(
      actual.registry.chainByKey("stellar-testnet").networkPassphrase,
      "Test SDF Network ; September 2015",
    );
  } finally {
    actual.cleanup();
  }
});

async function withMockRpcServer(handler, fn) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const payload = body ? JSON.parse(body) : {};
      handler(payload, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const url = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(url);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("#428 keeps separate status codes for absent configured value vs unavailable RPC response in local fixture", async () => {
  await withMockRpcServer(
    (payload, res) => {
      if (payload.method === "getNetwork") {
        // Omit axelarName & cctpDomain to simulate absent configured values
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: payload.id,
            result: { passphrase: chain.networkPassphrase },
          }),
        );
        return;
      }
      if (payload.method === "getLedgerEntries") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: payload.id, result: { entries: [] } }));
        return;
      }
      // simulateTransaction fails with HTTP 503 to exercise unavailable RPC response
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "service unavailable" }));
    },
    async (rpcUrl) => {
      const report = await verifyLiveEndpoint({
        rpcUrl,
        network: "stellar-testnet",
        selected,
      });
      assert.notEqual(STATUS_CODES.MISSING, STATUS_CODES.UNREACHABLE);
      assert.equal(report.statusCounts[STATUS_CODES.VERIFIED], 1);
      assert.equal(report.statusCounts[STATUS_CODES.MISSING], 2);
      assert.ok(report.statusCounts[STATUS_CODES.UNREACHABLE] > 0);
      const axelarField = report.results.find(
        (r) => r.field === "network.axelarName",
      );
      const providerField = report.results.find((r) =>
        r.field.startsWith("provider."),
      );
      assert.equal(axelarField.statusCode, STATUS_CODES.MISSING);
      assert.equal(providerField.statusCode, STATUS_CODES.UNREACHABLE);
      assert.equal(report.rpcStages.getNetwork, "ok");
      assert.equal(report.rpcStages.simulateTransaction, "unreachable");
      assert.equal(report.healthy, false);
    },
  );
});

test("#429 read-only CLI invocation with no signer completes all intended public read checks", async () => {
  const root = new URL("../../..", import.meta.url).pathname;
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const actual = await loadRegistry(`git:${head}`);
  const emptyHome = mkdtempSync(path.join(tmpdir(), "hyperion-nosigner-"));
  const seenMethods = [];
  try {
    const netChain = actual.registry.chainByKey("stellar-testnet");
    const netAssets = actual.registry.assetsOn("stellar-testnet");
    const netRails = actual.registry.railContracts("stellar-testnet");
    await withMockRpcServer(
      (payload, res) => {
        seenMethods.push(payload.method);
        res.writeHead(200, { "content-type": "application/json" });
        if (payload.method === "getNetwork") {
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: payload.id,
              result: {
                passphrase: netChain.networkPassphrase,
                axelarName: netChain.axelarName,
                cctpDomain: netChain.cctpDomain,
              },
            }),
          );
          return;
        }
        if (payload.method === "getLedgerEntries") {
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: payload.id,
              result: { entries: [] },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: payload.id,
            result: {
              tokens: netAssets.map((a) => ({ ...a })),
              providers: {
                cctp: netRails?.cctp ?? {},
                "axelar-its": netRails?.axelar ?? {},
              },
            },
          }),
        );
      },
      async (rpcUrl) => {
        const script = path.join(root, "script/stellar/verify-registry.mjs");
        const cleanEnv = {
          PATH: process.env.PATH,
          HOME: emptyHome,
          XDG_CONFIG_HOME: emptyHome,
        };
        const run = spawnSync(
          process.execPath,
          [
            script,
            "--rpc",
            rpcUrl,
            "--network",
            "stellar-testnet",
            "--revision",
            `git:${head}`,
          ],
          { env: cleanEnv, encoding: "utf8", timeout: 15000 },
        );
        assert.equal(run.status, 0, run.stderr);
        const report = JSON.parse(run.stdout);
        assert.equal(report.readOnly, true);
        assert.equal(report.signerInitialized, false);
        assert.deepEqual(seenMethods, [
          "getNetwork",
          "getLedgerEntries",
          "simulateTransaction",
        ]);
        assert.equal(report.rpcStages.getNetwork, "ok");
        assert.equal(report.rpcStages.getLedgerEntries, "ok");
        assert.equal(report.rpcStages.simulateTransaction, "ok");
      },
    );
  } finally {
    actual.cleanup();
    rmSync(emptyHome, { recursive: true, force: true });
  }
});

test("#431 dependency graph mode is deterministic and uses no network or signer", async () => {
  const root = new URL("../../..", import.meta.url).pathname;
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const actual = await loadRegistry(`git:${head}`);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("network must not be used in graph mode");
  };
  try {
    const first = buildDependencyGraph("stellar-testnet", actual);
    const second = buildDependencyGraph("stellar-testnet", actual);
    assert.equal(JSON.stringify(first), JSON.stringify(second));
    assert.equal(first.mode, "dependency-graph");
    assert.equal(first.readOnly, true);
    assert.equal(first.networkUsed, false);
    assert.equal(first.signerUsed, false);
    assert.ok(
      first.nodes.registryFiles.includes(
        "packages/protocol/src/registry/index.ts",
      ),
    );
    assert.ok(first.nodes.artifactIds.includes("network:stellar-testnet"));
    assert.ok(
      first.nodes.rpcReadStages.some((s) => s.method === "getNetwork"),
    );
    assert.ok(
      first.nodes.rpcReadStages.every((s) => s.readOnly && !s.signerRequired),
    );
    assert.ok(first.edges.length > 0);

    const script = path.join(root, "script/stellar/verify-registry.mjs");
    const cliArgs = [
      script,
      "--graph",
      "--network",
      "stellar-testnet",
      "--revision",
      `git:${head}`,
    ];
    const run1 = spawnSync(process.execPath, cliArgs, {
      encoding: "utf8",
      timeout: 15000,
    });
    const run2 = spawnSync(process.execPath, cliArgs, {
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(run1.status, 0, run1.stderr);
    assert.equal(run1.stdout, run2.stdout);
  } finally {
    globalThis.fetch = originalFetch;
    actual.cleanup();
  }
});
