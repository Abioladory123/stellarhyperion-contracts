#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  MAX_ARCHIVE_BYTES,
  collectPackageFiles,
  parsePackageArchive,
  readRegularFile,
} from "./archive.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const SUPPORTED_RESOLUTION_MODES = Object.freeze({
  node16: { module: "Node16", moduleResolution: "Node16" },
  nodenext: { module: "NodeNext", moduleResolution: "NodeNext" },
  bundler: { module: "ESNext", moduleResolution: "bundler" },
});

export const UNSUPPORTED_RESOLUTION_MODES = Object.freeze({
  node: "node10/classic resolution ignores package.json exports and cannot resolve @hyperion/protocol/abi",
  node10:
    "node10/classic resolution ignores package.json exports and cannot resolve @hyperion/protocol/abi",
  classic:
    "classic resolution ignores package.json exports and cannot resolve @hyperion/protocol/abi",
  commonjs:
    "@hyperion/protocol is ESM-only; package.json exports define import without a require condition",
  cjs: "@hyperion/protocol is ESM-only; package.json exports define import without a require condition",
});

export function resolveModeSpec(mode) {
  const normalized = String(mode ?? "")
    .trim()
    .toLowerCase();
  if (Object.hasOwn(SUPPORTED_RESOLUTION_MODES, normalized)) {
    return {
      mode: normalized,
      supported: true,
      ...SUPPORTED_RESOLUTION_MODES[normalized],
    };
  }
  if (Object.hasOwn(UNSUPPORTED_RESOLUTION_MODES, normalized)) {
    return {
      mode: normalized,
      supported: false,
      reason: UNSUPPORTED_RESOLUTION_MODES[normalized],
    };
  }
  return {
    mode: normalized || String(mode),
    supported: false,
    reason: `unknown TypeScript moduleResolution mode "${String(mode)}"`,
  };
}

export function resolveMinimumCompiler(root = packageRoot) {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const declared = manifest.devDependencies?.typescript;
  if (typeof declared !== "string" || !declared.trim()) {
    throw new Error("package.json devDependencies.typescript must declare the minimum compiler");
  }
  const tscPath = [
    join(root, "node_modules", "typescript", "bin", "tsc"),
    join(root, "node_modules", "typescript", "bin", "tsc6"),
  ].find((candidate) => existsSync(candidate));
  if (!tscPath) {
    throw new Error(`declared minimum TypeScript compiler (${declared}) is not installed`);
  }
  return { declared, tscPath };
}

export function buildConsumerTsconfig(spec) {
  if (!spec.supported) {
    throw new Error(`unsupported TypeScript resolution mode "${spec.mode}": ${spec.reason}`);
  }
  return {
    compilerOptions: {
      target: "ES2023",
      lib: ["ES2023"],
      module: spec.module,
      moduleResolution: spec.moduleResolution,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
    include: ["index.ts"],
  };
}

const CONSUMER_FIXTURE_SOURCE = [
  'import { CHAIN_KEYS, chainByKey, encodeNote } from "@hyperion/protocol";',
  'import { cctpAdapterAbi, routerAbi } from "@hyperion/protocol/abi";',
  "",
  "const key = CHAIN_KEYS[0];",
  "if (key) {",
  "  void chainByKey(key);",
  "}",
  "void encodeNote;",
  "void routerAbi;",
  "void cctpAdapterAbi;",
  "",
].join("\n");

export function verifyExportModes(
  files,
  { modes = Object.keys(SUPPORTED_RESOLUTION_MODES), root = packageRoot } = {},
) {
  const compiler = resolveMinimumCompiler(root);
  const specs = modes.map((mode) => {
    const spec = resolveModeSpec(mode);
    if (!spec.supported) {
      throw new Error(`unsupported TypeScript resolution mode "${spec.mode}": ${spec.reason}`);
    }
    return spec;
  });

  const temporary = mkdtempSync(join(tmpdir(), "hyperion-protocol-ts-compat-"));
  try {
    const installedPackage = join(temporary, "node_modules", "@hyperion", "protocol");
    for (const [relativePath, contents] of files) {
      const target = resolve(installedPackage, ...relativePath.split("/"));
      if (!target.startsWith(`${installedPackage}${sep}`)) {
        throw new Error(`unsafe package path: ${relativePath}`);
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents, { flag: "wx", mode: 0o644 });
    }

    const results = [];
    for (const spec of specs) {
      const consumerDir = join(temporary, `consumer-${spec.mode}`);
      mkdirSync(consumerDir, { recursive: true });
      writeFileSync(
        join(consumerDir, "package.json"),
        `${JSON.stringify({ name: `compat-${spec.mode}`, private: true, type: "module" }, null, 2)}\n`,
      );
      writeFileSync(
        join(consumerDir, "tsconfig.json"),
        `${JSON.stringify(buildConsumerTsconfig(spec), null, 2)}\n`,
      );
      writeFileSync(join(consumerDir, "index.ts"), CONSUMER_FIXTURE_SOURCE);

      execFileSync(process.execPath, [compiler.tscPath, "-p", "tsconfig.json"], {
        cwd: consumerDir,
        encoding: "utf8",
        timeout: 30000,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const listed = execFileSync(
        process.execPath,
        [compiler.tscPath, "-p", "tsconfig.json", "--listFilesOnly"],
        {
          cwd: consumerDir,
          encoding: "utf8",
          timeout: 30000,
          stdio: ["ignore", "pipe", "pipe"],
        },
      )
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const pulledSource = listed.filter(
        (file) =>
          file.includes(`${sep}packages${sep}protocol${sep}src${sep}`) ||
          file.includes("/packages/protocol/src/"),
      );
      if (pulledSource.length > 0) {
        throw new Error(
          `mode "${spec.mode}" silently pulled source files: ${pulledSource.join(", ")}`,
        );
      }

      const resolvedDist = listed.filter(
        (file) =>
          file.includes(`${sep}@hyperion${sep}protocol${sep}dist${sep}`) ||
          file.includes("/@hyperion/protocol/dist/"),
      );
      if (
        !resolvedDist.some(
          (file) => file.endsWith("dist/index.d.ts") || file.endsWith(`dist${sep}index.d.ts`),
        ) ||
        !resolvedDist.some(
          (file) =>
            file.endsWith("dist/abi/index.d.ts") || file.endsWith(`dist${sep}abi${sep}index.d.ts`),
        )
      ) {
        throw new Error(
          `mode "${spec.mode}" did not resolve packaged dist declarations for "." and "./abi"`,
        );
      }

      results.push({ mode: spec.mode, status: "supported", resolvedCount: resolvedDist.length });
    }

    return {
      compiler: compiler.declared,
      supported: results,
      unsupported: Object.entries(UNSUPPORTED_RESOLUTION_MODES).map(([mode, reason]) => ({
        mode,
        status: "unsupported",
        reason,
      })),
    };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function parseArgs(args) {
  let archive = null;
  const modes = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--archive") {
      archive = args[++i];
      if (!archive) throw new Error("--archive requires a path");
    } else if (arg === "--mode") {
      const mode = args[++i];
      if (!mode) throw new Error("--mode requires a resolution mode");
      modes.push(mode);
    } else {
      throw new Error("usage: verify-exports.mjs [--archive ARCHIVE_PATH] [--mode MODE]");
    }
  }
  return { archive, modes: modes.length > 0 ? modes : undefined };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { archive, modes } = parseArgs(process.argv.slice(2));
    const files = archive
      ? parsePackageArchive(readRegularFile(resolve(archive), MAX_ARCHIVE_BYTES))
      : collectPackageFiles(packageRoot);
    const report = verifyExportModes(files, { modes });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`export compatibility check failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
