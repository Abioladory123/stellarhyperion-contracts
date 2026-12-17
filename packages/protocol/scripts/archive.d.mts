export interface PackageDifferences {
  changed: Array<{
    path: string;
    expectedSha256: string;
    actualSha256: string;
  }>;
  missing: Array<{ path: string; sha256: string }>;
  extra: Array<{ path: string; sha256: string }>;
}

export interface ArchiveInventoryEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface InspectedPackageArchive {
  archiveSha256: string;
  tarSha256: string;
  inventory: ArchiveInventoryEntry[];
  files: Map<string, Buffer>;
}

export interface ArchiveReproducibilityReport {
  leftArchiveSha256: string;
  rightArchiveSha256: string;
  archiveHashMatch: boolean;
  leftTarSha256: string;
  rightTarSha256: string;
  uncompressedInventoryMatch: boolean;
  semanticContentMatch: boolean;
  inventory: ArchiveInventoryEntry[];
  differences: PackageDifferences;
}

export const MAX_ARCHIVE_BYTES: number;
export function readRegularFile(path: string, maximum?: number): Buffer;
export function sha256(value: Uint8Array): string;
export function validatePackageManifest(manifest: unknown, path?: string): void;
export function cleanPackageBuild(packageRoot: string): void;
export function collectPackageFiles(packageRoot: string): Map<string, Buffer>;
export function createPackageArchive(files: Map<string, Buffer>): Buffer;
export function parsePackageArchive(input: Buffer): Map<string, Buffer>;
export function comparePackageFiles(
  actual: Map<string, Buffer>,
  expected: Map<string, Buffer>,
): PackageDifferences;
export function inspectPackageArchive(input: Buffer): InspectedPackageArchive;
export function compareArchiveReproducibility(
  leftInput: Buffer,
  rightInput: Buffer,
): ArchiveReproducibilityReport;
export function smokeTestPackage(files: Map<string, Buffer>): void;
export function verifyConsumerTypes(files: Map<string, Buffer>, tscBinPath?: string): void;
