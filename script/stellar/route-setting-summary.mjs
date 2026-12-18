#!/usr/bin/env node
// Read-only summary of the settings a governance action touches, from canonical action data.
// Pure data: it never calls contract setters and says nothing about signer approval.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// method -> [setting label, key of the proposed value in action.args]
const SETTINGS = {
  SetFeeBps: [["config.fee_bps", "bps"]],
  SetTreasury: [["config.treasury", "address"]],
  SetAdmin: [["config.admin", "address"]],
  SetGuardian: [["config.guardian", "address"]],
  SetTimelockDelay: [["config.timelock_delay", "delay"]],
  SetFlowWindow: [["config.flow_window_ledgers", "window"]],
  SetAdapter: [["route.adapter", "address"]],
  SetRailReceiver: [["route.rail_receiver", "address"]],
  EnableRoute: [["route.enabled", "enabled"]],
  SetRouteFlowLimit: [["route.flow_limit", "limit"]],
  SetRouteMaxSingleTransfer: [["route.max_single_transfer", "limit"]],
  SetRouteConfig: [["route.max_single_transfer", "maxSingleTransfer"]],
  SetDestinationFlowLimit: [["route.destination_flow_limit", "limit"]],
};

export function summarizeAction(record) {
  const action = record?.action;
  const settings = SETTINGS[action?.method];
  if (!settings) throw new Error(`No route or config setting summary for ${action?.method}`);
  const current = record.current ?? {};
  const lines = settings.map(([label, key]) => {
    const next = action.args?.[key];
    if (next === undefined) throw new Error(`Missing argument ${key} for ${action.method}`);
    const now = current[label];
    if (now === undefined) return `${label}: unknown -> ${next}`;
    return String(now) === String(next) ? `${label}: ${now} (no change, no-op)` : `${label}: ${now} -> ${next}`;
  });
  return { method: action.method, route: action.args?.route ?? null, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: route-setting-summary.mjs action.json");
    const summary = summarizeAction(JSON.parse(readFileSync(process.argv[2], "utf8")));
    process.stdout.write(summary.lines.join("\n") + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
