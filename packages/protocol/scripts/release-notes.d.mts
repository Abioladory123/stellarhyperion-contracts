export interface ExportSurfaceDiff {
  added: string[];
  removed: string[];
}

export interface AddedExampleSummary {
  source: string;
  summary: string;
}

export interface ConsumerArchiveSummary {
  packageName: string;
  packageVersion: string;
  archiveName: string;
  entrypoints: Array<{
    subpath: string;
    importTarget: string | null;
  }>;
  archiveSha256: string | null;
  fileCount: number | null;
  verifyCommand: string;
}

export function parseExportSurface(source: string | null | undefined): Set<string>;
export function diffExportSurfaces(
  baseSource: string | null | undefined,
  headSource: string | null | undefined,
): ExportSurfaceDiff;
export function extractAddedExamples(
  baseMarkdown: string | null | undefined,
  headMarkdown: string | null | undefined,
  sourceLabel?: string,
): AddedExampleSummary[];
export function resolveSafeReleaseNotesOutput(outArg: string): string;
export function summarizeConsumerArchiveUpdates(options?: {
  packageJson?: Record<string, unknown>;
  packageVersion?: string;
  packageName?: string;
  exportsMap?: Record<string, unknown>;
  manifest?: { archiveSha256?: string; files?: unknown[] } | null;
}): ConsumerArchiveSummary;
export function generateReleaseNotesSkeleton(options?: {
  baseRef?: string;
  headRef?: string;
  repositoryRoot?: string;
  packageJson?: Record<string, unknown>;
  rootExportsDiff?: ExportSurfaceDiff;
  abiExportsDiff?: ExportSurfaceDiff;
  packageExportsChanges?: Array<{ subpath: string; before: unknown; after: unknown }>;
  addedExamples?: AddedExampleSummary[];
  archiveUpdates?: ConsumerArchiveSummary;
  manifest?: { archiveSha256?: string; files?: unknown[] } | null;
}): string;
