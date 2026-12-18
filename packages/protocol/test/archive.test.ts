import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import {
  collectPackageFiles,
  compareArchiveReproducibility,
  comparePackageFiles,
  createPackageArchive,
  parsePackageArchive,
  readRegularFile,
  sha256,
  smokeTestPackage,
  verifyConsumerTypes,
} from "../scripts/archive.mjs";

function packageFiles(): Map<string, Buffer> {
  return new Map([
    [
      "package.json",
      Buffer.from(
        JSON.stringify({
          name: "@hyperion/protocol",
          version: "0.1.0",
          type: "module",
          exports: {
            ".": { import: "./dist/index.js" },
            "./abi": { import: "./dist/abi/index.js" },
          },
        }),
      ),
    ],
    ["README.md", Buffer.from("protocol fixture\n")],
    ["dist/index.js", Buffer.from("export const root = true;\n")],
    ["dist/abi/index.js", Buffer.from("export const abi = true;\n")],
  ]);
}

function rawArchive(
  entries: { path: string; content?: Buffer; mode?: number; type?: number }[],
): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const content = entry.content ?? Buffer.alloc(0);
    const header = Buffer.alloc(512);
    header.write(entry.path, 0, 100, "utf8");
    const octal = (offset: number, length: number, value: number) =>
      header.write(`${value.toString(8).padStart(length - 1, "0")}\0`, offset, length, "ascii");
    octal(100, 8, entry.mode ?? 0o644);
    octal(108, 8, 0);
    octal(116, 8, 0);
    octal(124, 12, content.length);
    octal(136, 12, 0);
    header.fill(0x20, 148, 156);
    header[156] = entry.type ?? 0x30;
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
    chunks.push(header, content);
    const padding = (512 - (content.length % 512)) % 512;
    if (padding) chunks.push(Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks), { level: 9 });
}

describe("SDK release archives", () => {
  it("reads bounded regular descriptors and rejects links and directories", () => {
    const root = mkdtempSync(join(tmpdir(), "protocol-file-boundary-"));
    try {
      const path = join(root, "source");
      const link = join(root, "link");
      writeFileSync(path, "abcd");
      symlinkSync(path, link);
      expect(readRegularFile(path, 4).toString()).toBe("abcd");
      expect(() => readRegularFile(path, 3)).toThrow(/bounded regular file|size limit/);
      expect(() => readRegularFile(link, 4)).toThrow();
      expect(() => readRegularFile(root, 4)).toThrow(/regular file/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("round-trips an archive and loads both exports in an isolated consumer", () => {
    const expected = packageFiles();
    const actual = parsePackageArchive(createPackageArchive(expected));
    expect(comparePackageFiles(actual, expected)).toEqual({
      changed: [],
      missing: [],
      extra: [],
    });
    smokeTestPackage(expected);
  });

  it("verifies packaged declarations preserve bigint types and reject number conversions", () => {
    const typed = new Map(packageFiles());
    typed.set(
      "package.json",
      Buffer.from(
        JSON.stringify({
          name: "@hyperion/protocol",
          version: "0.1.0",
          type: "module",
          types: "./dist/index.d.ts",
          exports: {
            ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
            "./abi": { types: "./dist/abi/index.d.ts", import: "./dist/abi/index.js" },
          },
        }),
      ),
    );
    const declarations = [
      "export declare const RouteKind: { readonly Cctp: 0 };",
      "export type RouteKind = 0;",
      "export interface RouteMeta { readonly kind: RouteKind; readonly slug: string; }",
      "export declare const ROUTE_META: Readonly<Record<RouteKind, RouteMeta>>;",
      "export interface ConvertResult { readonly converted: bigint; readonly dust: bigint; }",
      "export interface FeeSplit { readonly net: bigint; readonly fee: bigint; }",
      "export declare function applyFee(amount: bigint, feeBps: number): FeeSplit;",
      "export declare function convertDecimalsExact(amount: bigint, from: number, to: number): bigint;",
    ].join("\n");
    typed.set("dist/index.d.ts", Buffer.from(`${declarations}\n`));
    typed.set("dist/abi/index.d.ts", Buffer.from("export declare const abi: true;\n"));

    verifyConsumerTypes(typed);

    const degraded = new Map(typed);
    degraded.set(
      "dist/index.d.ts",
      Buffer.from(`${declarations.replace("amount: bigint", "amount: number")}\n`),
    );
    expect(() => {
      verifyConsumerTypes(degraded);
    }).toThrow(/unexpectedly succeeded/);
  });

  it("reports actual content changes, missing files and extra files with digests", () => {
    const expected = packageFiles();
    const changed = new Map(expected);
    changed.set("dist/abi/index.js", Buffer.from("export const abi = false;\n"));
    changed.delete("dist/index.js");
    changed.set("dist/unexpected.js", Buffer.from("export {};\n"));

    const result = comparePackageFiles(
      parsePackageArchive(createPackageArchive(changed)),
      expected,
    );
    expect(result.changed).toEqual([
      {
        path: "dist/abi/index.js",
        expectedSha256: sha256(expected.get("dist/abi/index.js")!),
        actualSha256: sha256(changed.get("dist/abi/index.js")!),
      },
    ]);
    expect(result.missing).toEqual([
      { path: "dist/index.js", sha256: sha256(expected.get("dist/index.js")!) },
    ]);
    expect(result.extra).toEqual([
      { path: "dist/unexpected.js", sha256: sha256(changed.get("dist/unexpected.js")!) },
    ]);
  });

  it("rejects executable entries, lifecycle hooks, duplicate entries and traversal", () => {
    expect(() =>
      parsePackageArchive(
        rawArchive([{ path: "package/bin/run.js", content: Buffer.from(""), mode: 0o755 }]),
      ),
    ).toThrow(/unexpected executable file: bin\/run\.js/);

    const hooked = packageFiles();
    hooked.set(
      "package.json",
      Buffer.from(
        JSON.stringify({
          name: "@hyperion/protocol",
          version: "0.1.0",
          scripts: { postinstall: "node hook.js" },
          exports: {
            ".": { import: "./dist/index.js" },
            "./abi": { import: "./dist/abi/index.js" },
          },
        }),
      ),
    );
    expect(() => parsePackageArchive(createPackageArchiveForTest(hooked))).toThrow(
      /lifecycle hook "postinstall"/,
    );

    const packageJson = packageFiles().get("package.json")!;
    expect(() =>
      parsePackageArchive(
        rawArchive([
          { path: "package/package.json", content: packageJson },
          { path: "package/package.json", content: packageJson },
        ]),
      ),
    ).toThrow(/duplicate archive entry: package\.json/);
    expect(() =>
      parsePackageArchive(rawArchive([{ path: "package/../escape", content: Buffer.from("x") }])),
    ).toThrow(/unsafe archive path/);
  });

  it("distinguishes reproducible uncompressed inventory and semantic content from gzip metadata", () => {
    const fixture = packageFiles();
    const dirA = mkdtempSync(join(tmpdir(), "protocol-repro-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "protocol-repro-b-"));
    try {
      const writeFixture = (root: string, mtimeSeconds: number) => {
        for (const [relPath, content] of fixture) {
          const target = join(root, relPath);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, content);
          utimesSync(target, mtimeSeconds, mtimeSeconds);
        }
      };

      writeFixture(dirA, 1_700_000_000);
      writeFixture(dirB, 1_750_000_000);

      const archiveA = createPackageArchive(collectPackageFiles(dirA));
      const archiveB = createPackageArchive(collectPackageFiles(dirB));
      expect(compareArchiveReproducibility(archiveA, archiveB)).toMatchObject({
        archiveHashMatch: true,
        uncompressedInventoryMatch: true,
        semanticContentMatch: true,
        differences: { changed: [], missing: [], extra: [] },
      });

      // Mutate gzip header clock (bytes 4..7) and OS byte (byte 9) without touching tar content.
      const archiveBWithGzipMeta = Buffer.from(archiveB);
      archiveBWithGzipMeta.writeUInt32LE(1_750_000_000, 4);
      archiveBWithGzipMeta[9] = 3;

      const report = compareArchiveReproducibility(archiveA, archiveBWithGzipMeta);
      expect(report.archiveHashMatch).toBe(false);
      expect(report.leftArchiveSha256).not.toBe(report.rightArchiveSha256);
      expect(report.uncompressedInventoryMatch).toBe(true);
      expect(report.semanticContentMatch).toBe(true);
      expect(report.differences).toEqual({ changed: [], missing: [], extra: [] });

      const modified = new Map(fixture);
      modified.set("dist/index.js", Buffer.from("export const root = false;\n"));
      const modifiedArchive = createPackageArchive(modified);
      const driftReport = compareArchiveReproducibility(archiveA, modifiedArchive);
      expect(driftReport.archiveHashMatch).toBe(false);
      expect(driftReport.uncompressedInventoryMatch).toBe(false);
      expect(driftReport.semanticContentMatch).toBe(false);
      expect(driftReport.differences.changed).toHaveLength(1);
    } finally {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });
});

function createPackageArchiveForTest(files: Map<string, Buffer>): Buffer {
  const entries = [...files.entries()].map(([path, content]) => ({
    path: `package/${path}`,
    content,
  }));
  return rawArchive(entries);
}
