#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const PINNED_TOOLCHAIN = Object.freeze({
  foundryVersion: "v1.5.1",
  nodeEngines: ">=20.11",
  ciNodeMajor: 22,
});

function defaultExec(command, args) {
  return execFileSync(command, args, {
    cwd: packageRoot,
    encoding: "utf8",
    timeout: 15000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Parse `forge --version` output into normalized version and optional commit metadata. */
export function parseForgeVersion(rawOutput) {
  const raw = String(rawOutput ?? "").trim();
  if (!raw) {
    throw new Error("forge --version produced empty output");
  }
  const versionMatch = /\b(?:forge(?:\s+Version:)?\s+)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i.exec(
    raw,
  );
  if (!versionMatch) {
    throw new Error(`unable to parse forge version from: ${raw}`);
  }
  const semver = versionMatch[1];
  const baseVersion = semver.split("-")[0];
  const commitMatch =
    /Commit SHA:\s*([0-9a-f]{7,40})/i.exec(raw) ?? /\(([0-9a-f]{7,40})\b/i.exec(raw);
  return {
    raw,
    version: semver,
    baseVersion,
    commit: commitMatch ? commitMatch[1] : null,
  };
}

/** Parse a Node.js version string such as `v22.14.0` into numeric components. */
export function parseNodeVersion(rawOutput) {
  const raw = String(rawOutput ?? "").trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(raw);
  if (!match) {
    throw new Error(`unable to parse node version from: ${raw}`);
  }
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  return {
    raw,
    version: `v${major}.${minor}.${patch}`,
    major,
    minor,
    patch,
  };
}

/** Parse an npm version string such as `10.9.2`. */
export function parseNpmVersion(rawOutput) {
  const raw = String(rawOutput ?? "").trim();
  const match = /^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(raw);
  if (!match) {
    throw new Error(`unable to parse npm version from: ${raw}`);
  }
  return {
    raw,
    version: match[1],
  };
}

function normalizePinnedFoundry(pinned) {
  return String(pinned ?? PINNED_TOOLCHAIN.foundryVersion)
    .trim()
    .replace(/^v/i, "");
}

function satisfiesNodeFloor(nodeInfo) {
  return nodeInfo.major > 20 || (nodeInfo.major === 20 && nodeInfo.minor >= 11);
}

/** Collect native Foundry and Node/npm runner versions without loosening tool pinning. */
export function collectToolchainReport(options = {}) {
  const exec = options.exec ?? defaultExec;
  const packageJsonPath = options.packageJsonPath ?? join(packageRoot, "package.json");
  const pkg = JSON.parse(readFileSync(packageJsonPath, "utf8"));
  const expectedFoundry = options.expectedFoundryVersion ?? PINNED_TOOLCHAIN.foundryVersion;
  const expectedNodeEngines = pkg.engines?.node ?? PINNED_TOOLCHAIN.nodeEngines;
  const expectedCiNodeMajor = options.expectedCiNodeMajor ?? PINNED_TOOLCHAIN.ciNodeMajor;

  const forgeRaw = options.forgeVersionOutput ?? exec("forge", ["--version"]);
  const nodeRaw = options.nodeVersionOutput ?? process.version;
  const npmRaw =
    options.npmVersionOutput ??
    exec(process.platform === "win32" ? "npm.cmd" : "npm", ["--version"]);

  const forge = parseForgeVersion(forgeRaw);
  const node = parseNodeVersion(nodeRaw);
  const npm = parseNpmVersion(npmRaw);

  const pinnedBase = normalizePinnedFoundry(expectedFoundry);
  const foundryMatchesPin =
    forge.baseVersion === pinnedBase && !forge.version.toLowerCase().includes("nightly");
  const nodeSatisfiesEngines = satisfiesNodeFloor(node);
  const nodeMatchesCiMajor = node.major === expectedCiNodeMajor;

  return {
    schemaVersion: 1,
    capturedAt: options.capturedAt ?? new Date().toISOString(),
    runner: {
      os: options.platform ?? process.platform,
      arch: options.arch ?? process.arch,
    },
    expected: {
      foundryVersion: expectedFoundry,
      nodeEngines: expectedNodeEngines,
      ciNodeMajor: expectedCiNodeMajor,
    },
    observed: {
      forge,
      node,
      npm,
    },
    pinning: {
      strict: true,
      foundryMatchesPin,
      nodeSatisfiesEngines,
      nodeMatchesCiMajor,
    },
  };
}

/**
 * Diagnose toolchain mismatches between a CI test artifact and a local failure report
 * without loosening tool pinning.
 */
export function compareToolchainReports(ciReport, localReport) {
  const mismatches = [];
  const ciExpectedFoundry = ciReport.expected?.foundryVersion ?? PINNED_TOOLCHAIN.foundryVersion;
  const localExpectedFoundry =
    localReport.expected?.foundryVersion ?? PINNED_TOOLCHAIN.foundryVersion;

  if (ciExpectedFoundry !== localExpectedFoundry) {
    mismatches.push({
      tool: "foundry",
      field: "expected.foundryVersion",
      ciValue: ciExpectedFoundry,
      localValue: localExpectedFoundry,
      severity: "error",
      remediation: `Restore pinned FOUNDRY_VERSION=${ciExpectedFoundry} instead of loosening tool pinning.`,
    });
  }

  const ciForge = ciReport.observed?.forge?.baseVersion ?? ciReport.observed?.forge?.version;
  const localForge =
    localReport.observed?.forge?.baseVersion ?? localReport.observed?.forge?.version;
  const localForgeRaw = localReport.observed?.forge?.version ?? "";
  const pinnedBase = normalizePinnedFoundry(ciExpectedFoundry);

  if (
    localForge !== pinnedBase ||
    ciForge !== localForge ||
    localForgeRaw.toLowerCase().includes("nightly")
  ) {
    mismatches.push({
      tool: "foundry",
      field: "observed.forge.version",
      ciValue: ciForge ?? null,
      localValue: localForge ?? null,
      severity: "error",
      remediation: `Install pinned Foundry ${ciExpectedFoundry} (e.g. foundryup --install ${ciExpectedFoundry}) and rebuild evm/.`,
    });
  } else if (
    ciReport.observed?.forge?.commit &&
    localReport.observed?.forge?.commit &&
    ciReport.observed.forge.commit !== localReport.observed.forge.commit
  ) {
    mismatches.push({
      tool: "foundry",
      field: "observed.forge.commit",
      ciValue: ciReport.observed.forge.commit,
      localValue: localReport.observed.forge.commit,
      severity: "info",
      remediation:
        "Same Foundry semver with different build commit; inspect binary provenance if behavior diverges.",
    });
  }

  const localNode = localReport.observed?.node;
  const ciNode = ciReport.observed?.node;
  if (!localNode || !satisfiesNodeFloor(localNode)) {
    mismatches.push({
      tool: "node",
      field: "observed.node.version",
      ciValue: ciNode?.version ?? null,
      localValue: localNode?.version ?? null,
      severity: "error",
      remediation: `Upgrade local Node.js to satisfy ${ciReport.expected?.nodeEngines ?? PINNED_TOOLCHAIN.nodeEngines} (CI uses Node ${String(ciReport.expected?.ciNodeMajor ?? PINNED_TOOLCHAIN.ciNodeMajor)}).`,
    });
  } else if (ciNode && localNode.major !== ciNode.major) {
    mismatches.push({
      tool: "node",
      field: "observed.node.major",
      ciValue: ciNode.version,
      localValue: localNode.version,
      severity: "warning",
      remediation: `Switch local Node.js to v${String(ciNode.major)}.x to match the CI runner.`,
    });
  }

  const ciNpm = ciReport.observed?.npm?.version;
  const localNpm = localReport.observed?.npm?.version;
  if (ciNpm && localNpm && ciNpm !== localNpm) {
    mismatches.push({
      tool: "npm",
      field: "observed.npm.version",
      ciValue: ciNpm,
      localValue: localNpm,
      severity: "info",
      remediation: "npm version differs; use `npm ci --ignore-scripts` inside packages/protocol.",
    });
  }

  return {
    pinningLoosened: false,
    strictPinning: true,
    compatible: mismatches.every((entry) => entry.severity !== "error"),
    mismatches,
  };
}

function main(args) {
  if (args.length === 2 && args[0] === "--out" && args[1]) {
    const outPath = resolve(args[1]);
    const report = collectToolchainReport({
      expectedFoundryVersion: process.env.FOUNDRY_VERSION || PINNED_TOOLCHAIN.foundryVersion,
    });
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    process.stdout.write(
      `toolchain report: forge=${report.observed.forge.version} (pin ${report.expected.foundryVersion}), node=${report.observed.node.version}, npm=${report.observed.npm.version}\n`,
    );
    return;
  }

  if (args.length === 3 && args[0] === "--compare" && args[1] && args[2]) {
    const ciReport = JSON.parse(readFileSync(resolve(args[1]), "utf8"));
    const localReport = JSON.parse(readFileSync(resolve(args[2]), "utf8"));
    const diagnosis = compareToolchainReports(ciReport, localReport);
    process.stdout.write(`${JSON.stringify(diagnosis, null, 2)}\n`);
    if (!diagnosis.compatible) process.exitCode = 1;
    return;
  }

  throw new Error(
    "usage: toolchain-report.mjs --out REPORT.json | --compare CI_REPORT.json LOCAL_REPORT.json",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`toolchain-report: ${error.message}\n`);
    process.exitCode = 2;
  }
}
