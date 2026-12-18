import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { readFileSync } from "node:fs";

import {
  reconcileAxelarPayment,
  reconcileAxelarEvidence,
  annotateAxelarEvents,
  decodeOutboundNote,
  decodeInboundNote,
} from "../reconcile-axelar.mjs";

const FIXTURES_DIR = resolve("script/stellar/test/fixtures/reconciliation");

test("reconciles exact matching outbound note and candidate payment as verified", () => {
  const fixture = JSON.parse(
    readFileSync(join(FIXTURES_DIR, "verified", "evidence.json"), "utf8"),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, true);
  assert.equal(result.status, "verified");
  assert.equal(result.direction, "outbound");
  assert.deepEqual(result.discrepancies, []);
  assert.ok(result.agreements.includes("recipient"));
  assert.ok(result.agreements.includes("tokenId"));
  assert.ok(result.agreements.includes("amount"));
  assert.ok(result.agreements.includes("commandId"));
  assert.equal(
    result.rawReferences.sourceTxHash,
    "3f9c08e54d72803bba2a20bfa51829375e2ecb534d0263f5339f427f7fef4036",
  );
  assert.equal(
    result.rawReferences.destinationTxHash,
    "0x89e1a2f64c8fbe5a73e6559388df1c3f27de15e5f396497f1f970220cb3d3c85",
  );
  assert.equal(result.details.displayNonce, "42");
});

test("reports unverified on mismatched recipient", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "mismatched-recipient", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(result.discrepancies.some((d) => d.includes("recipient mismatch")));
});

test("reports unverified on mismatched token ID", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "mismatched-token", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(result.discrepancies.some((d) => d.includes("token ID mismatch")));
});

test("reports unverified on mismatched amount", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "mismatched-amount", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(result.discrepancies.some((d) => d.includes("amount mismatch")));
});

test("reports unverified on partial receipt", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "partial-receipt", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(
    result.discrepancies.some((d) => d.includes("partial receipt detected")),
  );
});

test("reports unverified on missing command ID", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "missing-command-id", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(
    result.discrepancies.some((d) =>
      d.includes("missing candidate command ID"),
    ),
  );
});

test("reports unverified on missing candidate payment", () => {
  const fixture = JSON.parse(
    readFileSync(
      join(FIXTURES_DIR, "missing-candidate", "evidence.json"),
      "utf8",
    ),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(
    result.discrepancies.some((d) => d.includes("missing candidate payment")),
  );
});

test("reports unverified on malformed note payload", () => {
  const fixture = JSON.parse(
    readFileSync(join(FIXTURES_DIR, "malformed-note", "evidence.json"), "utf8"),
  );
  const result = reconcileAxelarEvidence(fixture);

  assert.equal(result.verified, false);
  assert.equal(result.status, "unverified");
  assert.ok(
    result.discrepancies.some((d) => d.includes("malformed note payload")),
  );
});

test("inbound note reconciliation verifies when Strkey and payment agree", () => {
  // Inbound note: [version=1][kind=0][len=56][GA5ZYIIVYDX5GRF2BKEQD2Y47ZCPG3HX3PUUNPVQ5ZECB57MJG7RLVNR][nonce=99]
  const strkey = "GA5ZYIIVYDX5GRF2BKEQD2Y47ZCPG3HX3PUUNPVQ5ZECB57MJG7RLVNR";
  const strkeyBytes = Buffer.from(strkey, "ascii");
  const nonceBytes = Buffer.alloc(8);
  nonceBytes.writeBigUInt64BE(99n, 0);

  const inboundNoteHex =
    "0x" +
    Buffer.concat([
      Buffer.from([1, 0, strkeyBytes.length]),
      strkeyBytes,
      nonceBytes,
    ]).toString("hex");

  const source = {
    direction: "inbound",
    note: inboundNoteHex,
    tokenId:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    amount: "1000000000",
    commandId:
      "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    rawReferences: { sourceChain: "ethereum", sourceBlock: 12345 },
  };

  const matchingCandidate = {
    recipient: strkey,
    tokenId:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    amount: "1000000000",
    commandId:
      "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    rawReferences: { destinationChain: "stellar", destinationLedger: 67890 },
  };

  const verifiedResult = reconcileAxelarPayment(source, matchingCandidate);
  assert.equal(verifiedResult.verified, true);
  assert.equal(verifiedResult.status, "verified");
  assert.equal(verifiedResult.direction, "inbound");
  assert.equal(verifiedResult.details.expectedRecipient, strkey);

  const mismatchedCandidate = {
    recipient: "GCLWGQBMKCR5W65Q56T77UDCH5GYJ6JISD6G3JOHY5RCD2X6YODP2W4D",
    tokenId:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    amount: "1000000000",
    commandId:
      "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  };
  const unverifiedResult = reconcileAxelarPayment(source, mismatchedCandidate);
  assert.equal(unverifiedResult.verified, false);
  assert.equal(unverifiedResult.status, "unverified");
  assert.ok(
    unverifiedResult.discrepancies.some((d) =>
      d.includes("recipient mismatch"),
    ),
  );
});

test("bare ITS fields cannot establish encoded Hyperion note intent", () => {
  const source = {
    direction: "outbound",
    recipient: "0x1111111111111111111111111111111111111111",
    tokenId:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    amount: "2500000",
    commandId:
      "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  };
  const candidate = {
    recipient: "0x1111111111111111111111111111111111111111",
    tokenId:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    amount: "2500000",
    commandId:
      "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  };
  const res = reconcileAxelarPayment(source, candidate);
  assert.equal(res.verified, false);
  assert.equal(res.status, "unverified");
  assert.ok(
    res.discrepancies.some((d) => d.includes("missing encoded source note")),
  );
});

test("CLI executes properly with --fixture and --strict flags", () => {
  const verifiedFixture = join(FIXTURES_DIR, "verified");
  const cliPath = resolve("script/stellar/reconcile-axelar.mjs");

  const runVerified = spawnSync(
    "node",
    [cliPath, "--fixture", verifiedFixture, "--strict"],
    {
      encoding: "utf8",
    },
  );
  assert.equal(runVerified.status, 0);
  const parsedVerified = JSON.parse(runVerified.stdout);
  assert.equal(parsedVerified.verified, true);

  const unverifiedFixture = join(FIXTURES_DIR, "mismatched-recipient");
  const runUnverified = spawnSync(
    "node",
    [cliPath, "--fixture", unverifiedFixture, "--strict"],
    {
      encoding: "utf8",
    },
  );
  assert.equal(runUnverified.status, 1);
  const parsedUnverified = JSON.parse(runUnverified.stdout);
  assert.equal(parsedUnverified.verified, false);
  assert.equal(parsedUnverified.status, "unverified");
});

test("annotates multi-event transactions with known log roles and marks unrelated events without proving payout", () => {
  const fixturePath = join(FIXTURES_DIR, "multi-event-tx.json");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  const report = annotateAxelarEvents(fixture);

  assert.equal(report.mode, "offline-event-annotation");
  assert.equal(report.evidenceOnly, true);
  assert.equal(report.executionProofVerified, false);
  assert.equal(report.sufficientEvidenceOfPayout, false);
  assert.equal(report.payoutVerificationStatus, "not-verified-by-annotation");

  assert.equal(report.summary.totalEvents, 5);
  assert.equal(report.summary.knownRoleCount, 4);
  assert.equal(report.summary.unrelatedCount, 1);

  assert.equal(report.annotations[0].role, "router_outbound");
  assert.equal(report.annotations[0].known, true);
  assert.equal(report.annotations[1].role, "axelar_adapter_dispatched");
  assert.equal(report.annotations[1].known, true);
  assert.equal(report.annotations[2].role, "axelar_its_transfer");
  assert.equal(report.annotations[3].role, "axelar_gas_payment");
  assert.equal(report.annotations[4].role, "unrelated");
  assert.equal(report.annotations[4].known, false);
  assert.equal(report.annotations[4].relatedToAxelarFlow, false);

  for (const entry of report.annotations) {
    assert.equal(entry.sufficientEvidenceOfPayout, false);
  }

  const cliPath = resolve("script/stellar/reconcile-axelar.mjs");
  const cliRun = spawnSync("node", [cliPath, "--annotate", fixturePath], {
    encoding: "utf8",
  });
  assert.equal(cliRun.status, 0);
  const parsed = JSON.parse(cliRun.stdout);
  assert.equal(parsed.sufficientEvidenceOfPayout, false);
  assert.equal(parsed.summary.unrelatedCount, 1);
});

// Builds a complete 29-byte outbound note: version, 20-byte recipient, 8-byte nonce.
function outboundNoteHex(recipientByte, nonce) {
  const nonceBytes = Buffer.alloc(8);
  nonceBytes.writeBigUInt64BE(nonce, 0);
  return (
    "0x" +
    Buffer.concat([
      Buffer.from([1]),
      Buffer.alloc(20, recipientByte),
      nonceBytes,
    ]).toString("hex")
  );
}

const SAME_AMOUNT_TOKEN_ID = `0x${"a".repeat(64)}`;
const SAME_AMOUNT_COMMAND_ID = `0x${"e".repeat(64)}`;

function sameAmountSource(note) {
  return {
    direction: "outbound",
    note,
    tokenId: SAME_AMOUNT_TOKEN_ID,
    amount: "2500000",
    commandId: SAME_AMOUNT_COMMAND_ID,
  };
}

test("identical request amounts with different recipients keep distinct receipt notes", () => {
  const noteA = outboundNoteHex(0x11, 7n);
  const noteB = outboundNoteHex(0x22, 7n);
  const recipientA = `0x${"11".repeat(20)}`;
  const recipientB = `0x${"22".repeat(20)}`;

  const candidate = (recipient) => ({
    recipient,
    tokenId: SAME_AMOUNT_TOKEN_ID,
    amount: "2500000",
    commandId: SAME_AMOUNT_COMMAND_ID,
  });

  const reportA = reconcileAxelarPayment(
    sameAmountSource(noteA),
    candidate(recipientA),
  );
  const reportB = reconcileAxelarPayment(
    sameAmountSource(noteB),
    candidate(recipientB),
  );

  // Same amount, but each exported report keeps its own recipient and note.
  assert.equal(reportA.details.expectedAmount, reportB.details.expectedAmount);
  assert.equal(reportA.details.expectedRecipient, recipientA);
  assert.equal(reportB.details.expectedRecipient, recipientB);
  assert.notEqual(reportA.rawReferences.rawNote, reportB.rawReferences.rawNote);
  assert.equal(reportA.verified, true);
  assert.equal(reportB.verified, true);

  // A candidate paying the other recipient is not accepted for either note.
  const crossed = reconcileAxelarPayment(
    sameAmountSource(noteA),
    candidate(recipientB),
  );
  assert.equal(crossed.verified, false);
  assert.ok(crossed.discrepancies.some((d) => d.includes("recipient mismatch")));
});

test("gas quote is recorded as an observation and never changes verification", () => {
  const fixture = JSON.parse(
    readFileSync(join(FIXTURES_DIR, "verified", "evidence.json"), "utf8"),
  );

  // No quote: the observation is null and the verdict is unchanged.
  const withoutQuote = reconcileAxelarEvidence(fixture);
  assert.equal(withoutQuote.observations.gasQuote, null);
  assert.equal(withoutQuote.verified, true);

  // With a quote: it is copied as an observation and still not a verification result.
  const quoted = structuredClone(fixture);
  quoted.sourceIntent.gasQuote = {
    amount: "1200000",
    token: "native",
    provider: "fixture-gas-service",
  };
  const withQuote = reconcileAxelarEvidence(quoted);
  assert.equal(withQuote.observations.gasQuote.origin, "source");
  assert.equal(withQuote.observations.gasQuote.observationOnly, true);
  assert.equal(withQuote.observations.gasQuote.amount, "1200000");
  assert.equal(withQuote.verified, withoutQuote.verified);
  assert.deepEqual(withQuote.agreements, withoutQuote.agreements);
  assert.deepEqual(withQuote.discrepancies, withoutQuote.discrepancies);
  assert.equal(withQuote.executionProofVerified, false);
});

test("route summary keeps the same canonical identity after a local provider restart", async () => {
  const fixture = JSON.parse(
    readFileSync(join(FIXTURES_DIR, "verified", "evidence.json"), "utf8"),
  );
  const before = reconcileAxelarEvidence(fixture);

  // Simulate the mock provider restarting by loading a fresh module instance,
  // then rebuilding the summary from the same unsigned evidence.
  const restarted = await import(`../reconcile-axelar.mjs?restart=${Date.now()}`);
  const after = restarted.reconcileAxelarEvidence(fixture);

  assert.notEqual(restarted.reconcileAxelarEvidence, reconcileAxelarEvidence);
  assert.deepEqual(after.details, before.details);
  assert.deepEqual(after.rawReferences, before.rawReferences);
  assert.equal(after.details.expectedCommandId, before.details.expectedCommandId);
  assert.equal(after.details.expectedTokenId, before.details.expectedTokenId);
  assert.equal(after.details.displayNonce, before.details.displayNonce);

  // Nothing is invented: no progress or execution proof appears after the restart.
  assert.equal(after.status, before.status);
  assert.deepEqual(after.agreements, before.agreements);
  assert.deepEqual(after.discrepancies, before.discrepancies);
  assert.equal(after.evidenceOnly, true);
  assert.equal(after.executionProofVerified, false);
});
