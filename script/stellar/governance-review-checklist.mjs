#!/usr/bin/env node
// Builds an offline review checklist from a queued governance action record.
// Pure data: no network access, no signing, no transactions. Signer material is rejected.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const METHODS = [
  "SetFeeBps", "SetTreasury", "SetAdmin", "SetGuardian", "SetAdapter", "SetRailReceiver",
  "EnableRoute", "RegisterToken", "RaiseTokenFlowLimit", "SetRouteFlowLimit", "SetTimelockDelay",
  "SetFlowWindow", "Upgrade", "SetRouteConfig", "SetRouteMaxSingleTransfer",
  "SetDestinationFlowLimit", "BeginStorageMigration",
];
const FORBIDDEN = /secret|seed|private|signer|mnemonic/i;

function reject(value, path = "input") {
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN.test(key)) throw new Error(`Refusing signer material at ${path}.${key}`);
    reject(child, `${path}.${key}`);
  }
}

export function buildChecklist(record) {
  reject(record);
  const queued = record?.queued;
  if (!Number.isSafeInteger(queued?.id) || queued.id < 0) throw new Error("Supply queued.id");
  if (!METHODS.includes(queued.method)) throw new Error(`Unknown method ${queued.method}`);
  if (!Number.isSafeInteger(queued.queuedAt) || !Number.isSafeInteger(queued.eta) || queued.eta < queued.queuedAt)
    throw new Error("Supply queued.queuedAt and queued.eta (eta must not precede queuedAt)");
  const deployment = record.deployment ?? {};
  const context = {
    network: deployment.network ?? "unknown",
    router: deployment.router ?? "unknown",
  };
  return {
    actionId: queued.id,
    method: queued.method,
    expectedDelaySeconds: queued.eta - queued.queuedAt,
    deployment: context,
    checklist: [
      `Action ${queued.id} calls ${queued.method} on router ${context.router} (${context.network})`,
      `Confirm the ${queued.eta - queued.queuedAt}s delay matches the configured timelock delay`,
      "Confirm the arguments against the approved change request",
      "Confirm the deployment context above is the intended network and router",
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: governance-review-checklist.mjs action.json");
    const report = buildChecklist(JSON.parse(readFileSync(process.argv[2], "utf8")));
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
