#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(packageRoot, "..", "..");

function gitRead(args, root = repositoryRoot) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function readGitFile(ref, repoRelativePath, root = repositoryRoot) {
  try {
    return gitRead(["show", `${ref}:${repoRelativePath}`], root);
  } catch {
    return null;
  }
}

/** Extract exported module specifiers and named exports from a TypeScript barrel file. */
export function parseExportSurface(source) {
  const exports = new Set();
  if (!source) return exports;
  for (const line of String(source).split(/\r?\n/)) {
    const starMatch = /^\s*export\s+\*\s+from\s+["']([^"']+)["']/.exec(line);
    if (starMatch) {
      exports.add(`* from ${starMatch[1]}`);
      continue;
    }
    const namedFromMatch = /^\s*export\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/.exec(
      line,
    );
    if (namedFromMatch) {
      for (const part of namedFromMatch[1].split(",")) {
        const name = part.trim();
        if (name) exports.add(`${name} from ${namedFromMatch[2]}`);
      }
      continue;
    }
    const declMatch =
      /^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z0-9_$]+)/.exec(
        line,
      );
    if (declMatch) {
      exports.add(declMatch[1]);
    }
  }
  return exports;
}

/** Diff export surfaces between a base revision and a head revision. */
export function diffExportSurfaces(baseSource, headSource) {
  const baseExports = parseExportSurface(baseSource);
  const headExports = parseExportSurface(headSource);
  const added = [...headExports].filter((item) => !baseExports.has(item)).sort();
  const removed = [...baseExports].filter((item) => !headExports.has(item)).sort();
  return { added, removed };
}

/** Extract added example headings or fenced code blocks between base and head markdown. */
export function extractAddedExamples(baseMarkdown, headMarkdown, sourceLabel = "README.md") {
  const collect = (markdown) => {
    const entries = new Set();
    if (!markdown) return entries;
    let currentHeading = sourceLabel;
    const lines = String(markdown).split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const heading = /^#{1,4}\s+(.+)$/.exec(line);
      if (heading) {
        currentHeading = heading[1].trim();
        if (/example/i.test(currentHeading)) {
          entries.add(`${sourceLabel}: ${currentHeading}`);
        }
      }
      if (/^```(?:ts|typescript|js|mjs|sh|bash)\b/.test(line)) {
        const preview = (lines[index + 1] ?? "").trim();
        if (preview) {
          entries.add(`${sourceLabel} (${currentHeading}): \`${preview}\``);
        }
      }
    }
    return entries;
  };

  const baseEntries = collect(baseMarkdown);
  const headEntries = collect(headMarkdown);
  return [...headEntries]
    .filter((entry) => !baseEntries.has(entry))
    .sort()
    .map((summary) => ({ source: sourceLabel, summary }));
}

function isInsideDir(parentDir, targetPath) {
  const rel = relative(resolve(parentDir), resolve(targetPath));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Ensure output path cannot write into another repository or arbitrary system path. */
export function resolveSafeReleaseNotesOutput(outArg) {
  const resolved = resolve(outArg);
  const releaseDir = join(packageRoot, "release");
  const tempRoot = resolve(process.env.RUNNER_TEMP || tmpdir());
  if (!isInsideDir(releaseDir, resolved) && !isInsideDir(tempRoot, resolved)) {
    throw new Error(
      "release-notes output must be inside packages/protocol/release/ or RUNNER_TEMP/tmpdir",
    );
  }
  return resolved;
}

/** Summarize expected consumer archive updates without publishing or modifying other repos. */
export function summarizeConsumerArchiveUpdates(options = {}) {
  const pkg =
    options.packageJson ?? JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  const version = options.packageVersion ?? pkg.version;
  const name = options.packageName ?? pkg.name;
  const exportsMap = options.exportsMap ?? pkg.exports ?? {};
  const archiveName = `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`;
  const manifest = options.manifest ?? null;
  return {
    packageName: name,
    packageVersion: version,
    archiveName,
    entrypoints: Object.entries(exportsMap).map(([subpath, target]) => ({
      subpath,
      importTarget: typeof target === "string" ? target : (target?.import ?? null),
    })),
    archiveSha256: manifest?.archiveSha256 ?? null,
    fileCount: Array.isArray(manifest?.files) ? manifest.files.length : null,
    verifyCommand: `npm run verify:archive -- release/${archiveName}`,
  };
}

/** Generate an offline protocol SDK release notes skeleton in Markdown. */
export function generateReleaseNotesSkeleton(options = {}) {
  const baseRef = options.baseRef ?? "HEAD~1";
  const headRef = options.headRef ?? "HEAD";
  const root = options.repositoryRoot ?? repositoryRoot;

  let pkg = options.packageJson;
  if (!pkg) {
    pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  }

  let rootExportsDiff = options.rootExportsDiff;
  let abiExportsDiff = options.abiExportsDiff;
  let packageExportsChanges = options.packageExportsChanges;
  let addedExamples = options.addedExamples;

  if (!rootExportsDiff) {
    const baseIndex = readGitFile(baseRef, "packages/protocol/src/index.ts", root);
    const headIndex =
      readGitFile(headRef, "packages/protocol/src/index.ts", root) ??
      readFileSync(join(packageRoot, "src/index.ts"), "utf8");
    rootExportsDiff = diffExportSurfaces(baseIndex, headIndex);
  }

  if (!abiExportsDiff) {
    const baseAbi = readGitFile(baseRef, "packages/protocol/src/abi/index.ts", root);
    const headAbi =
      readGitFile(headRef, "packages/protocol/src/abi/index.ts", root) ??
      (existsSync(join(packageRoot, "src/abi/index.ts"))
        ? readFileSync(join(packageRoot, "src/abi/index.ts"), "utf8")
        : "");
    abiExportsDiff = diffExportSurfaces(baseAbi, headAbi);
  }

  if (!packageExportsChanges) {
    const basePkgRaw = readGitFile(baseRef, "packages/protocol/package.json", root);
    const baseExports = basePkgRaw ? (JSON.parse(basePkgRaw).exports ?? {}) : {};
    const headExports = pkg.exports ?? {};
    const allKeys = new Set([...Object.keys(baseExports), ...Object.keys(headExports)]);
    packageExportsChanges = [];
    for (const key of [...allKeys].sort()) {
      const before = JSON.stringify(baseExports[key] ?? null);
      const after = JSON.stringify(headExports[key] ?? null);
      if (before !== after) {
        packageExportsChanges.push({
          subpath: key,
          before: baseExports[key] ?? null,
          after: headExports[key] ?? null,
        });
      }
    }
  }

  if (!addedExamples) {
    const baseReadme = readGitFile(baseRef, "packages/protocol/README.md", root);
    const headReadme =
      readGitFile(headRef, "packages/protocol/README.md", root) ??
      readFileSync(join(packageRoot, "README.md"), "utf8");
    addedExamples = extractAddedExamples(baseReadme, headReadme, "packages/protocol/README.md");
  }

  const archiveUpdates =
    options.archiveUpdates ??
    summarizeConsumerArchiveUpdates({
      packageJson: pkg,
      manifest: options.manifest,
    });

  const lines = [
    `# ${archiveUpdates.packageName} ${archiveUpdates.packageVersion} Release Notes (Offline Skeleton)`,
    "",
    `- **Base ref**: \`${baseRef}\``,
    `- **Head ref**: \`${headRef}\``,
    "- **Mode**: offline-only (does not publish or modify another repository)",
    "",
    "## Known Changed Exports",
    "",
  ];

  const hasExportChanges =
    rootExportsDiff.added.length > 0 ||
    rootExportsDiff.removed.length > 0 ||
    abiExportsDiff.added.length > 0 ||
    abiExportsDiff.removed.length > 0 ||
    packageExportsChanges.length > 0;

  if (!hasExportChanges) {
    lines.push("- No export surface changes detected between base and head.");
  } else {
    for (const item of rootExportsDiff.added) {
      lines.push(`- Added root export: \`${item}\``);
    }
    for (const item of rootExportsDiff.removed) {
      lines.push(`- Removed root export: \`${item}\``);
    }
    for (const item of abiExportsDiff.added) {
      lines.push(`- Added ABI export: \`${item}\``);
    }
    for (const item of abiExportsDiff.removed) {
      lines.push(`- Removed ABI export: \`${item}\``);
    }
    for (const change of packageExportsChanges) {
      lines.push(
        `- Updated package.json export \`${change.subpath}\`: ${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`,
      );
    }
  }

  lines.push("", "## Added Examples", "");
  if (addedExamples.length === 0) {
    lines.push("- No new examples detected in package documentation.");
  } else {
    for (const example of addedExamples) {
      lines.push(`- ${example.summary}`);
    }
  }

  lines.push(
    "",
    "## Expected Consumer Archive Updates",
    "",
    `- **Archive**: \`${archiveUpdates.archiveName}\``,
    `- **Entrypoints**: ${archiveUpdates.entrypoints.map((e) => `\`${e.subpath}\` -> \`${String(e.importTarget)}\``).join(", ")}`,
    `- **Archive SHA-256**: ${archiveUpdates.archiveSha256 ? `\`${archiveUpdates.archiveSha256}\`` : "_pending `npm run release`_"}`,
    `- **Packaged file count**: ${archiveUpdates.fileCount !== null ? String(archiveUpdates.fileCount) : "_pending `npm run release`_"}`,
    `- **Verification command**: \`${archiveUpdates.verifyCommand}\``,
    "",
    "## Maintainer Checklist",
    "",
    "- [ ] Review changed exports for semver impact.",
    "- [ ] Verify added examples match the built SDK exports.",
    "- [ ] Build and verify the offline release archive (`npm run release && npm run verify:archive -- <archive>`).",
    "- [ ] Confirm no automated publish or external repository modification was performed.",
    "",
  );

  return lines.join("\n");
}

function main(args) {
  let baseRef = "HEAD~1";
  let headRef = "HEAD";
  let outPath = null;
  let manifestPath = null;

  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag === "--base" && value) {
      baseRef = value;
      i += 1;
    } else if (flag === "--head" && value) {
      headRef = value;
      i += 1;
    } else if (flag === "--out" && value) {
      outPath = resolveSafeReleaseNotesOutput(value);
      i += 1;
    } else if (flag === "--manifest" && value) {
      manifestPath = resolve(value);
      i += 1;
    } else {
      throw new Error(
        "usage: release-notes.mjs [--base REF] [--head REF] [--manifest MANIFEST.json] [--out PATH.md]",
      );
    }
  }

  const manifest = manifestPath ? JSON.parse(readFileSync(manifestPath, "utf8")) : null;
  const markdown = generateReleaseNotesSkeleton({ baseRef, headRef, manifest });
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, markdown, "utf8");
    process.stdout.write(`release notes skeleton: ${outPath}\n`);
  } else {
    process.stdout.write(markdown);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release-notes: ${error.message}\n`);
    process.exitCode = 1;
  }
}
