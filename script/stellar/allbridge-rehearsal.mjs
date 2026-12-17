#!/usr/bin/env node
/**
 * Read-only Allbridge adapter configuration projection and local seeded rehearsal tooling.
 *
 * Offline development and operator diagnostic helper:
 * - Projects only operator-relevant public identity, configured environment, and known route flags.
 * - Never performs balance reads, signature submission, or route activation.
 * - Runs local seeded rehearsals with deterministic scenario identifiers and exact decimal math.
 */

import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROUTE_SLUG = "allbridge";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseExactBigInt(value, field) {
  if (typeof value === "bigint") {
    if (value < 0n) throw new Error(`${field} must be non-negative`);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${field} must be a non-negative exact integer or decimal string`);
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new Error(`${field} must be a non-negative exact decimal integer`);
}

/**
 * Format an exact base-unit integer with `decimals` decimal places without floating-point rounding.
 */
export function formatExactDecimal(amountAtomic, decimals = 7) {
  const raw = parseExactBigInt(amountAtomic, "amountAtomic");
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 38) {
    throw new Error("decimals must be an integer between 0 and 38");
  }
  const str = raw.toString();
  if (decimals === 0) return str;
  const padded = str.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals);
  const frac = padded.slice(padded.length - decimals);
  return `${whole}.${frac}`;
}

function isRouteInTable(fixture) {
  if (Array.isArray(fixture?.routes) && fixture.routes.includes(ROUTE_SLUG)) {
    return true;
  }
  if (isRecord(fixture?.routeTable) && Object.prototype.hasOwnProperty.call(fixture.routeTable, ROUTE_SLUG)) {
    return true;
  }
  return false;
}

function projectLanes(lanes) {
  if (!Array.isArray(lanes)) return [];
  return lanes.map((lane, index) => {
    if (!isRecord(lane)) throw new Error(`lanes[${index}] must be an object`);
    return {
      chain: nonEmptyString(lane.chain) ?? `lane-${index}`,
      allbridgeChainId: Number.isSafeInteger(lane.allbridgeChainId) ? lane.allbridgeChainId : null,
      enabled: lane.enabled === true && lane.disabled !== true,
    };
  });
}

/**
 * Project only operator-relevant public identity, configured environment, and known route flags.
 * Balance reads, signature submission, and activation are explicitly out of scope and excluded.
 */
export function projectAllbridgeConfig(input) {
  if (!isRecord(input)) {
    throw new Error("Configuration input must be a JSON object");
  }

  const identity = isRecord(input.identity) ? input.identity : input;
  const env = isRecord(input.environment) ? input.environment : input;
  const flags = isRecord(input.routeFlags) ? input.routeFlags : input;

  const knownInRouteTable = isRouteInTable(input) || isRouteInTable(flags);
  const emergencyDisabled = flags.emergencyDisabled === true;
  const explicitlyDisabled =
    flags.disabled === true ||
    flags.routeEnabled === false ||
    flags.enabled === false ||
    env.status === "disabled" ||
    emergencyDisabled;
  const routeEnabled = !explicitlyDisabled && flags.routeEnabled === true;
  const railOpen = typeof flags.railOpen === "boolean" ? flags.railOpen : null;
  const lanes = projectLanes(input.lanes ?? flags.lanes);

  return {
    schemaVersion: 1,
    reportType: "allbridge-config-projection",
    publicIdentity: {
      adapter: nonEmptyString(identity.adapter),
      admin: nonEmptyString(identity.admin),
      router: nonEmptyString(identity.router),
      bridge: nonEmptyString(identity.bridge),
      native: nonEmptyString(identity.native),
      validatorPublicKey: nonEmptyString(identity.validatorPublicKey),
      validatorEpoch: Number.isSafeInteger(identity.validatorEpoch) ? identity.validatorEpoch : null,
    },
    environment: {
      network: nonEmptyString(env.network) ?? nonEmptyString(env.sourceNetwork),
      networkPassphrase: nonEmptyString(env.networkPassphrase),
      developmentOnly: env.developmentOnly === true,
      status: nonEmptyString(env.status) ?? (explicitlyDisabled ? "disabled" : "gated"),
    },
    routeFlags: {
      route: ROUTE_SLUG,
      knownInRouteTable,
      routeEnabled,
      emergencyDisabled,
      railOpen,
      lanes,
    },
    effects: {
      balanceReads: false,
      signatureSubmitted: false,
      routeActivated: false,
      transactionSubmitted: false,
    },
  };
}

/**
 * Evaluate local lane readiness from a fixture.
 * Presence in a route table is never treated as acceptance or readiness.
 */
export function evaluateLaneReadiness(input) {
  const projection = projectAllbridgeConfig(input);
  const reasons = [];

  if (projection.environment.status === "disabled") {
    reasons.push("Adapter status is explicitly disabled");
  }
  if (projection.environment.developmentOnly) {
    reasons.push("Configuration is marked development-only");
  }
  if (projection.routeFlags.emergencyDisabled) {
    reasons.push("Emergency disable flag is active");
  }
  if (!projection.routeFlags.routeEnabled) {
    reasons.push("Allbridge route is disabled");
  }
  if (projection.routeFlags.railOpen === false) {
    reasons.push("Allbridge rail is closed");
  }
  if (
    projection.routeFlags.lanes.length > 0 &&
    projection.routeFlags.lanes.every((lane) => lane.enabled !== true)
  ) {
    reasons.push("No configured lane is enabled");
  }

  const ready = reasons.length === 0;
  return {
    schemaVersion: 1,
    route: ROUTE_SLUG,
    knownInRouteTable: projection.routeFlags.knownInRouteTable,
    routeEnabled: projection.routeFlags.routeEnabled,
    ready,
    accepted: ready,
    reasons,
    projection,
  };
}

function deriveScenarioId(seed, network, destination, laneId) {
  const digest = createHash("sha256")
    .update(`allbridge-rehearsal:${seed}:${network}:${destination}:${laneId}`)
    .digest("hex")
    .slice(0, 16);
  return `allbridge-${digest}`;
}

function deriveSeededNonce(seed, step = 1) {
  const digest = createHash("sha256")
    .update(`nonce:${seed}:${step}`)
    .digest();
  return digest.readBigUInt64BE(0).toString();
}

function deriveMessageId(seed, amountAtomic, destination) {
  return createHash("sha256")
    .update(`message:${seed}:${amountAtomic}:${destination}`)
    .digest("hex");
}

/**
 * Run a local seeded rehearsal for an Allbridge fixture.
 * Scenario identifiers are deterministic for a given seed/fixture, while generated
 * transaction hashes and timing fields are allowed to vary across reruns.
 */
export function runLocalSeededRehearsal(fixture, options = {}) {
  if (!isRecord(fixture)) {
    throw new Error("Rehearsal fixture must be a JSON object");
  }
  const seed = nonEmptyString(options.seed ?? fixture.seed);
  if (!seed) {
    throw new Error("Rehearsal seed is required");
  }

  const projection = projectAllbridgeConfig(fixture);
  const destination = nonEmptyString(fixture.destination) ?? "ethereum";
  const laneId = nonEmptyString(fixture.laneId) ?? `${projection.environment.network ?? "local"}:${destination}`;
  const decimals = Number.isSafeInteger(fixture.decimals) ? fixture.decimals : 7;
  const amountAtomic = parseExactBigInt(fixture.amountAtomic ?? "10000000", "amountAtomic");

  const startedAtMs =
    typeof options.startedAtMs === "number" ? options.startedAtMs : Date.now();
  const durationMs =
    typeof options.durationMs === "number" ? options.durationMs : 12;
  const txHash =
    nonEmptyString(options.txHash) ?? randomBytes(32).toString("hex");

  const scenarioId = nonEmptyString(fixture.scenarioId) ?? deriveScenarioId(
    seed,
    projection.environment.network ?? "local",
    destination,
    laneId,
  );
  const nonce = deriveSeededNonce(seed, 1);
  const messageId = deriveMessageId(seed, amountAtomic.toString(), destination);

  return {
    schemaVersion: 1,
    status: "success",
    identifiers: {
      scenarioId,
      seed,
      laneId,
      route: ROUTE_SLUG,
      nonce,
      messageId,
    },
    execution: {
      txHash,
      startedAt: new Date(startedAtMs).toISOString(),
      completedAt: new Date(startedAtMs + durationMs).toISOString(),
      durationMs,
    },
    quantities: {
      token: nonEmptyString(fixture.token) ?? "USDC",
      decimals,
      amountAtomic: amountAtomic.toString(),
      amountDecimal: formatExactDecimal(amountAtomic, decimals),
    },
    projection,
  };
}

/**
 * Format a human-readable summary without rounding or float-converting base-unit quantities.
 */
export function formatRehearsalSummary(report) {
  if (!isRecord(report) || !isRecord(report.identifiers) || !isRecord(report.quantities)) {
    throw new Error("Valid rehearsal report is required");
  }
  const { identifiers, quantities, execution, status } = report;
  return [
    `Scenario: ${identifiers.scenarioId} (seed=${identifiers.seed}, lane=${identifiers.laneId})`,
    `Status: ${status}`,
    `Amount: ${quantities.amountDecimal} ${quantities.token} (${quantities.amountAtomic} base units, decimals=${quantities.decimals})`,
    `Tx: ${execution?.txHash ?? "n/a"} @ ${execution?.startedAt ?? "n/a"}`,
  ].join("\n");
}

/**
 * Compare two rehearsal runs using exact BigInt base-unit arithmetic and human-readable summaries.
 */
export function compareRehearsalRuns(runA, runB) {
  const amountA = parseExactBigInt(runA?.quantities?.amountAtomic, "runA.quantities.amountAtomic");
  const amountB = parseExactBigInt(runB?.quantities?.amountAtomic, "runB.quantities.amountAtomic");
  const differenceBaseUnits = amountA >= amountB ? amountA - amountB : amountB - amountA;
  const summaryA = formatRehearsalSummary(runA);
  const summaryB = formatRehearsalSummary(runB);

  return {
    amountA: amountA.toString(),
    amountB: amountB.toString(),
    differenceBaseUnits: differenceBaseUnits.toString(),
    equalBaseUnits: amountA === amountB,
    equalHumanReadable: summaryA === summaryB,
    summaryA,
    summaryB,
  };
}

function usage() {
  return [
    "Usage:",
    "  node script/stellar/allbridge-rehearsal.mjs --project <fixture.json>",
    "  node script/stellar/allbridge-rehearsal.mjs --rehearse <fixture.json> [--seed <seed>] [--summary]",
  ].join("\n");
}

function runCli(args) {
  if (args.length === 0 || args.includes("--help")) {
    console.log(usage());
    return;
  }
  const mode = args[0];
  const filePath = args[1];
  if (!filePath || (mode !== "--project" && mode !== "--rehearse")) {
    throw new Error(usage());
  }
  const input = JSON.parse(readFileSync(filePath, "utf8"));
  if (mode === "--project") {
    console.log(JSON.stringify(projectAllbridgeConfig(input), null, 2));
    return;
  }
  const seedIndex = args.indexOf("--seed");
  const seed = seedIndex !== -1 ? args[seedIndex + 1] : undefined;
  const report = runLocalSeededRehearsal(input, { seed });
  if (args.includes("--summary")) {
    console.log(formatRehearsalSummary(report));
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
