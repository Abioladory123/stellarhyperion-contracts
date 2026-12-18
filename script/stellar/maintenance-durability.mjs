#!/usr/bin/env node
// Labels each key in a maintenance report with its storage durability for operator output.
// Pure data: no network access, no signing.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const DURABILITIES = ["persistent", "temporary", "instance"];
const MAX_ENTRIES = 256;

export function labelDurability(entry) {
  if (entry === null || typeof entry !== "object" || typeof entry.key !== "string" || !entry.key.length)
    throw new Error("Each entry needs a key name");
  // The contract instance entry is stored with persistent durability but is reported separately.
  if (entry.durability === "instance") return "instance";
  if (entry.durability !== "persistent" && entry.durability !== "temporary")
    throw new Error(`Unknown durability for ${entry.key}`);
  return entry.durability;
}

export function labelMaintenanceReport(report) {
  if (!Array.isArray(report?.entries) || !report.entries.length || report.entries.length > MAX_ENTRIES)
    throw new Error(`Supply 1-${MAX_ENTRIES} report entries`);
  const entries = report.entries.map((e) => ({ ...e, storage: labelDurability(e) }));
  const counts = Object.fromEntries(DURABILITIES.map((d) => [d, 0]));
  for (const e of entries) counts[e.storage]++;
  return { entries, counts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: maintenance-durability.mjs report.json");
    const labelled = labelMaintenanceReport(JSON.parse(readFileSync(process.argv[2], "utf8")));
    process.stdout.write(JSON.stringify(labelled, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
