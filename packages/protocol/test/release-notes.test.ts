import { describe, expect, it } from "vitest";

import {
  diffExportSurfaces,
  extractAddedExamples,
  generateReleaseNotesSkeleton,
  resolveSafeReleaseNotesOutput,
  summarizeConsumerArchiveUpdates,
} from "../scripts/release-notes.mjs";

describe("offline protocol SDK release notes skeleton", () => {
  it("summarizes changed exports, added examples and expected consumer archive updates", () => {
    const baseIndex = 'export * from "./bytes.js";\nexport * from "./legacy.js";\n';
    const headIndex = 'export * from "./bytes.js";\nexport * from "./abi-compat.js";\n';
    const rootExportsDiff = diffExportSurfaces(baseIndex, headIndex);
    expect(rootExportsDiff).toEqual({
      added: ["* from ./abi-compat.js"],
      removed: ["* from ./legacy.js"],
    });

    const baseReadme =
      '## Overview\n\n```ts\nimport { formatUnits } from "@hyperion/protocol";\n```\n';
    const headReadme = `${baseReadme}\n### Example: ABI compatibility check\n\n\`\`\`ts\nimport { checkAbiCompat } from "@hyperion/protocol";\n\`\`\`\n`;
    const addedExamples = extractAddedExamples(
      baseReadme,
      headReadme,
      "packages/protocol/README.md",
    );
    expect(addedExamples).toHaveLength(2);

    const archiveUpdates = summarizeConsumerArchiveUpdates({
      packageName: "@hyperion/protocol",
      packageVersion: "0.2.0",
      exportsMap: {
        ".": { import: "./dist/index.js" },
        "./abi": { import: "./dist/abi/index.js" },
      },
      manifest: {
        archiveSha256: "a".repeat(64),
        files: ["package.json", "README.md", "dist/index.js"],
      },
    });

    const markdown = generateReleaseNotesSkeleton({
      baseRef: "v0.1.0",
      headRef: "v0.2.0",
      packageJson: { name: "@hyperion/protocol", version: "0.2.0" },
      rootExportsDiff,
      abiExportsDiff: { added: [], removed: [] },
      packageExportsChanges: [],
      addedExamples,
      archiveUpdates,
    });

    expect(markdown).toContain("# @hyperion/protocol 0.2.0 Release Notes (Offline Skeleton)");
    expect(markdown).toContain("offline-only (does not publish or modify another repository)");
    expect(markdown).toContain("Added root export: `* from ./abi-compat.js`");
    expect(markdown).toContain("Removed root export: `* from ./legacy.js`");
    expect(markdown).toContain("Example: ABI compatibility check");
    expect(markdown).toContain("hyperion-protocol-0.2.0.tgz");
    expect(markdown).toContain(`\`${"a".repeat(64)}\``);
    expect(markdown).toContain("Packaged file count**: 3");
  });

  it("refuses output paths outside packages/protocol/release or temp directories", () => {
    expect(() => resolveSafeReleaseNotesOutput("/etc/hosts")).toThrow(
      /must be inside packages\/protocol\/release\//,
    );
    expect(() => resolveSafeReleaseNotesOutput("../other-repo/CHANGELOG.md")).toThrow(
      /must be inside packages\/protocol\/release\//,
    );
  });
});
