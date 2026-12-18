#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ADMISSION_REPORT_SCHEMA_VERSION = 1;

export const DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS = Object.freeze({
  network: "stellar-testnet",
  protocolVersion: 23,
  maxWasmBytes: 65_536,
  maxCpuInsns: 100_000_000,
  maxReadBytes: 131_072,
  maxWriteBytes: 65_536,
});

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function evaluateArtifactAdmission({
  artifacts,
  previousReport = null,
  protocolAssumptions = DEFAULT_SOROBAN_PROTOCOL_ASSUMPTIONS,
}) {
  if (!Array.isArray(artifacts) || artifacts.length === 0) {
    throw new Error("Admission report requires at least one contract artifact.");
  }

  const previousByName = new Map(
    (previousReport?.contracts ?? []).map((entry) => [entry.name, entry]),
  );

  const contracts = artifacts.map((item) => {
    if (!item?.name || typeof item.name !== "string") {
      throw new Error("Artifact entry requires a contract name.");
    }
    const sizeBytes =
      typeof item.sizeBytes === "number"
        ? item.sizeBytes
        : statSync(item.wasmPath).size;
    const sha256 =
      typeof item.sha256 === "string"
        ? item.sha256
        : sha256File(item.wasmPath);

    const headroomBytes = protocolAssumptions.maxWasmBytes - sizeBytes;
    const oversized = sizeBytes > protocolAssumptions.maxWasmBytes;

    const sim = item.simulatedResources ?? null;
    const cpuInsns = sim?.cpuInsns ?? null;
    const readBytes = sim?.readBytes ?? null;
    const writeBytes = sim?.writeBytes ?? null;

    const resourceViolations = [];
    if (cpuInsns !== null && cpuInsns > protocolAssumptions.maxCpuInsns) {
      resourceViolations.push(`cpuInsns ${cpuInsns} > ${protocolAssumptions.maxCpuInsns}`);
    }
    if (readBytes !== null && readBytes > protocolAssumptions.maxReadBytes) {
      resourceViolations.push(`readBytes ${readBytes} > ${protocolAssumptions.maxReadBytes}`);
    }
    if (writeBytes !== null && writeBytes > protocolAssumptions.maxWriteBytes) {
      resourceViolations.push(`writeBytes ${writeBytes} > ${protocolAssumptions.maxWriteBytes}`);
    }

    const prev = previousByName.get(item.name) ?? null;
    const comparison = prev
      ? {
          previousSizeBytes: prev.sizeBytes,
          previousSha256: prev.sha256 ?? null,
          sizeDeltaBytes: sizeBytes - prev.sizeBytes,
          changed: prev.sha256 !== sha256 || prev.sizeBytes !== sizeBytes,
        }
      : null;

    const admitted = !oversized && resourceViolations.length === 0;
    return {
      name: item.name,
      sha256,
      sizeBytes,
      headroomBytes,
      oversized,
      simulatedResources: sim
        ? {
            cpuInsns,
            cpuHeadroom: cpuInsns !== null ? protocolAssumptions.maxCpuInsns - cpuInsns : null,
            readBytes,
            readHeadroom: readBytes !== null ? protocolAssumptions.maxReadBytes - readBytes : null,
            writeBytes,
            writeHeadroom:
              writeBytes !== null ? protocolAssumptions.maxWriteBytes - writeBytes : null,
          }
        : null,
      resourceViolations,
      comparison,
      admitted,
    };
  });

  const failures = contracts
    .filter((c) => !c.admitted)
    .map((c) =>
      c.oversized
        ? `${c.name}: oversized WASM (${c.sizeBytes} > ${protocolAssumptions.maxWasmBytes} bytes)`
        : `${c.name}: ${c.resourceViolations.join(", ")}`,
    );

  return {
    schemaVersion: ADMISSION_REPORT_SCHEMA_VERSION,
    unsigned: true,
    protocolAssumptions,
    admitted: failures.length === 0,
    failures,
    contracts,
  };
}

export function assertAdmissionPassed(report) {
  if (!report?.admitted) {
    throw new Error(
      `Deployment admission failed before signing:\n- ${(report?.failures ?? ["unknown failure"]).join("\n- ")}`,
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const prevIdx = args.indexOf("--previous");
  const outIdx = args.indexOf("--out");
  const previousPath = prevIdx >= 0 ? args[prevIdx + 1] : null;
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
  const wasmArgs = args.filter((a) => a.includes("=") && !a.startsWith("-"));

  if (wasmArgs.length === 0) {
    console.error("Usage: node script/stellar/admission-report.mjs [--previous <file>] [--out <file>] <name=wasmPath>...");
    process.exit(1);
  }

  const artifacts = wasmArgs.map((spec) => {
    const eq = spec.indexOf("=");
    return { name: spec.slice(0, eq), wasmPath: resolve(spec.slice(eq + 1)) };
  });
  const previousReport =
    previousPath && existsSync(previousPath)
      ? JSON.parse(readFileSync(previousPath, "utf8"))
      : null;

  const report = evaluateArtifactAdmission({ artifacts, previousReport });
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, serialized, "utf8");
  } else {
    process.stdout.write(serialized);
  }
  assertAdmissionPassed(report);
}
