#!/usr/bin/env node
/** Compile and run minimal browser and server consumer entries against a packed SDK archive. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  MAX_ARCHIVE_BYTES,
  extractPackageFiles,
  parsePackageArchive,
  readRegularFile,
} from "./archive.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tscBin = join(packageRoot, "node_modules", "typescript7", "bin", "tsc");
const viteBin = join(packageRoot, "node_modules", "vite", "bin", "vite.js");

const SHARED_CHECKS = [
  "import {",
  "  CHAIN_KEYS,",
  "  RouteKind,",
  "  assetsOn,",
  "  chainByKey,",
  "  formatUnits,",
  "  parseUnits,",
  "  railContracts,",
  "  routeFromSlug,",
  '} from "@hyperion/protocol";',
  'import { erc20Abi, hyperionRouterAbi } from "@hyperion/protocol/abi";',
  "",
  "export function assertExpectedExports(): void {",
  "  if (!Array.isArray(CHAIN_KEYS) || CHAIN_KEYS.length === 0) {",
  '    throw new Error("CHAIN_KEYS export is missing or empty");',
  "  }",
  '  const testnet = chainByKey("stellar-testnet");',
  '  if (!testnet || testnet.key !== "stellar-testnet") {',
  '    throw new Error("chainByKey(\\"stellar-testnet\\") did not resolve");',
  "  }",
  '  if (formatUnits(parseUnits("1.25", 7), 7) !== "1.25") {',
  '    throw new Error("amount math helpers did not round-trip");',
  "  }",
  '  if (routeFromSlug("cctp") !== RouteKind.Cctp) {',
  '    throw new Error("routeFromSlug(\\"cctp\\") did not resolve to RouteKind.Cctp");',
  "  }",
  '  if (assetsOn("stellar-testnet").length === 0) {',
  '    throw new Error("assetsOn(\\"stellar-testnet\\") returned no assets");',
  "  }",
  '  if (!railContracts("stellar-testnet")) {',
  '    throw new Error("railContracts(\\"stellar-testnet\\") returned null");',
  "  }",
  "  if (!Array.isArray(hyperionRouterAbi) || hyperionRouterAbi.length === 0) {",
  '    throw new Error("hyperionRouterAbi export is missing or empty");',
  "  }",
  "  if (!Array.isArray(erc20Abi) || erc20Abi.length === 0) {",
  '    throw new Error("erc20Abi export is missing or empty");',
  "  }",
  "}",
].join("\n");

function writeConsumerFixture(consumerRoot, installedRootUrl) {
  writeFileSync(
    join(consumerRoot, "package.json"),
    `${JSON.stringify({ name: "hyperion-consumer-check", private: true, type: "module" }, null, 2)}\n`,
  );

  writeFileSync(
    join(consumerRoot, "tsconfig.browser.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          lib: ["ES2023", "DOM"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          types: [],
          noEmit: true,
        },
        include: ["browser.ts"],
      },
      null,
      2,
    )}\n`,
  );

  writeFileSync(
    join(consumerRoot, "tsconfig.server.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          lib: ["ES2023"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          outDir: "dist-server",
          noEmit: false,
        },
        include: ["server.ts"],
      },
      null,
      2,
    )}\n`,
  );

  writeFileSync(
    join(consumerRoot, "vite.config.mjs"),
    [
      "export default {",
      '  logLevel: "silent",',
      "  build: {",
      '    outDir: "dist-browser",',
      "    emptyOutDir: true,",
      "    minify: false,",
      "    lib: {",
      '      entry: "browser.ts",',
      '      formats: ["es"],',
      '      fileName: () => "browser.bundle.js",',
      "    },",
      "  },",
      "};",
      "",
    ].join("\n"),
  );

  writeFileSync(
    join(consumerRoot, "browser.ts"),
    [
      SHARED_CHECKS,
      "",
      "export function verifyBrowserConsumer(): string {",
      "  assertExpectedExports();",
      '  return typeof window === "undefined" ? "browser-bundle-ok" : window.location.href;',
      "}",
      "",
    ].join("\n"),
  );

  writeFileSync(
    join(consumerRoot, "server.ts"),
    [
      SHARED_CHECKS,
      "",
      `const EXPECTED_PREFIX = ${JSON.stringify(installedRootUrl)};`,
      'for (const specifier of ["@hyperion/protocol", "@hyperion/protocol/abi"]) {',
      "  const resolved = import.meta.resolve(specifier);",
      "  if (!resolved.startsWith(EXPECTED_PREFIX)) {",
      "    throw new Error(`${specifier} resolved outside clean artifact install: ${resolved}`);",
      "  }",
      "}",
      "assertExpectedExports();",
      "",
    ].join("\n"),
  );
}

function runStep(command, args, cwd, label) {
  try {
    execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      timeout: 60000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const details = [error.stdout, error.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`${label} failed: ${details || error.message}`);
  }
}

export function verifyPackedConsumer(archivePath) {
  const bytes = readRegularFile(resolve(archivePath), MAX_ARCHIVE_BYTES);
  if (bytes.length === 0) throw new Error("supplied archive must be non-empty");
  const files = parsePackageArchive(bytes);

  const temporary = mkdtempSync(join(tmpdir(), "hyperion-protocol-consumer-"));
  try {
    const consumerRoot = join(temporary, "consumer");
    const installedRoot = join(consumerRoot, "node_modules", "@hyperion", "protocol");
    extractPackageFiles(files, installedRoot);
    writeConsumerFixture(consumerRoot, pathToFileURL(`${installedRoot}/dist/`).href);

    runStep(
      process.execPath,
      [tscBin, "-p", "tsconfig.browser.json"],
      consumerRoot,
      "browser typecheck",
    );
    runStep(process.execPath, [viteBin, "build"], consumerRoot, "browser vite build");
    runStep(
      process.execPath,
      [tscBin, "-p", "tsconfig.server.json"],
      consumerRoot,
      "server compile",
    );

    runStep(process.execPath, ["dist-server/server.js"], consumerRoot, "server entry execution");
    runStep(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import { verifyBrowserConsumer } from "./dist-browser/browser.bundle.js"; if (verifyBrowserConsumer() !== "browser-bundle-ok") throw new Error("unexpected browser bundle result");',
      ],
      consumerRoot,
      "browser bundle execution",
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [archivePath, ...extra] = process.argv.slice(2);
    if (!archivePath || extra.length) {
      throw new Error("usage: verify-consumer.mjs ARCHIVE_PATH");
    }
    verifyPackedConsumer(archivePath);
    process.stdout.write(
      "consumer checks succeeded: compiled and executed browser and server entries from packed artifact\n",
    );
  } catch (error) {
    process.stderr.write(`consumer verification failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
