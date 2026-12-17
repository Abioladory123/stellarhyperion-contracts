#!/usr/bin/env node
/**
 * Read-only Allbridge route inspection for offline and development tooling.
 *
 * Distinguishes an unknown token from a known token on a disabled route using
 * fixture registry data without changing Soroban adapter runtime behavior.
 */
import { pathToFileURL } from "node:url";

import { readBoundedFile } from "./check-allbridge-activation.mjs";

const MAX_REGISTRY_BYTES = 1_048_576;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeTokenKey(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function findRegistryToken(registry, token) {
  const target = normalizeTokenKey(token);
  if (!target || !isRecord(registry)) return null;

  const tokens = registry.tokens;
  if (Array.isArray(tokens)) {
    return (
      tokens.find((entry) => {
        if (!isRecord(entry)) return false;
        return (
          normalizeTokenKey(entry.symbol) === target ||
          normalizeTokenKey(entry.code) === target ||
          normalizeTokenKey(entry.sacId) === target ||
          normalizeTokenKey(entry.address) === target ||
          normalizeTokenKey(entry.localToken) === target
        );
      }) ?? null
    );
  }

  if (isRecord(tokens)) {
    for (const [key, entry] of Object.entries(tokens)) {
      if (normalizeTokenKey(key) === target) return { symbol: key, ...entry };
      if (
        isRecord(entry) &&
        (normalizeTokenKey(entry.symbol) === target ||
          normalizeTokenKey(entry.sacId) === target ||
          normalizeTokenKey(entry.address) === target ||
          normalizeTokenKey(entry.localToken) === target)
      ) {
        return { symbol: entry.symbol ?? key, ...entry };
      }
    }
  }

  if (
    isRecord(registry.candidate) &&
    normalizeTokenKey(registry.candidate.localToken) === target
  ) {
    return {
      symbol: registry.candidate.localToken,
      localToken: registry.candidate.localToken,
      routes: [registry.candidate.rail ?? "allbridge"],
      destination: registry.candidate.destination ?? null,
    };
  }

  return null;
}

/**
 * Inspect an Allbridge route configuration in read-only mode.
 *
 * @param {object} params
 * @param {string} params.token
 * @param {string} [params.destination]
 * @param {object} params.registry
 * @param {boolean} [params.routeEnabled]
 * @param {boolean} [params.adapterMapped]
 * @param {boolean} [params.railOpen]
 */
export function inspectAllbridgeRoute({
  token,
  destination = "ethereum",
  registry,
  routeEnabled = false,
  adapterMapped = false,
  railOpen = false,
}) {
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new Error("token must be a non-empty string");
  }
  const entry = findRegistryToken(registry, token);
  const tokenKnown = entry !== null;
  const knownRoutes = Array.isArray(entry?.routes) ? entry.routes : [];
  const allbridgeListedInRegistry = knownRoutes.includes("allbridge");

  let classification;
  let explanation;

  if (!tokenKnown) {
    classification = "unknown-token";
    explanation = `Token "${token}" is not present in the fixture registry; no Allbridge configuration exists.`;
  } else if (!routeEnabled) {
    classification = "known-token-disabled-route";
    explanation = adapterMapped
      ? `Token "${token}" is known in the fixture registry and mapped, but the Allbridge route is disabled.`
      : `Token "${token}" is known in the fixture registry (routes: ${knownRoutes.join(", ") || "none"}), but the Allbridge route is disabled and no active Allbridge mapping is enabled.`;
  } else if (!adapterMapped) {
    classification = "known-token-missing-adapter-mapping";
    explanation = `Token "${token}" is known in the fixture registry and the Allbridge route is enabled, but the adapter has no AssetLink mapping (TokenNotMapped).`;
  } else {
    classification = "configured";
    explanation = `Token "${token}" is known in the fixture registry, mapped on the Allbridge adapter, and the route is enabled.`;
  }

  return {
    schemaVersion: 1,
    rail: "allbridge",
    token,
    destination,
    classification,
    tokenKnown,
    allbridgeListedInRegistry,
    routeEnabled: Boolean(routeEnabled),
    adapterMapped: Boolean(adapterMapped),
    railOpen: Boolean(railOpen),
    registryEntry: entry,
    explanation,
    effects: {
      routeEnabled: false,
      transactionSubmitted: false,
      runtimeBehaviorChanged: false,
      note: "Read-only offline route inspection using fixture registry data.",
    },
  };
}

function usage() {
  return [
    "Usage: node script/stellar/inspect-allbridge-route.mjs --registry <fixture.json> --token <symbol-or-id> [--destination <chain>] [--route-enabled] [--adapter-mapped] [--rail-open]",
  ].join("\n");
}

function runCli(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage());
    return;
  }
  let registryPath;
  let token;
  let destination = "ethereum";
  let routeEnabled = false;
  let adapterMapped = false;
  let railOpen = false;

  const rest = [...args];
  while (rest.length > 0) {
    const flag = rest.shift();
    if (flag === "--route-enabled") {
      routeEnabled = true;
    } else if (flag === "--adapter-mapped") {
      adapterMapped = true;
    } else if (flag === "--rail-open") {
      railOpen = true;
    } else {
      const value = rest.shift();
      if (!value) throw new Error(`Missing value for ${flag}`);
      if (flag === "--registry") registryPath = value;
      else if (flag === "--token") token = value;
      else if (flag === "--destination") destination = value;
      else throw new Error(`Unexpected option: ${flag}`);
    }
  }

  if (!registryPath || !token) throw new Error(usage());
  const registry = JSON.parse(
    readBoundedFile(registryPath, MAX_REGISTRY_BYTES).toString("utf8"),
  );
  const report = inspectAllbridgeRoute({
    token,
    destination,
    registry,
    routeEnabled,
    adapterMapped,
    railOpen,
  });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
