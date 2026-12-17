export interface PinnedToolchainSpec {
  foundryVersion: string;
  nodeEngines: string;
  ciNodeMajor: number;
}

export interface ForgeVersionInfo {
  raw: string;
  version: string;
  baseVersion: string;
  commit: string | null;
}

export interface NodeVersionInfo {
  raw: string;
  version: string;
  major: number;
  minor: number;
  patch: number;
}

export interface NpmVersionInfo {
  raw: string;
  version: string;
}

export interface ToolchainReport {
  schemaVersion: number;
  capturedAt: string;
  runner: {
    os: string;
    arch: string;
  };
  expected: {
    foundryVersion: string;
    nodeEngines: string;
    ciNodeMajor: number;
  };
  observed: {
    forge: ForgeVersionInfo;
    node: NodeVersionInfo;
    npm: NpmVersionInfo;
  };
  pinning: {
    strict: boolean;
    foundryMatchesPin: boolean;
    nodeSatisfiesEngines: boolean;
    nodeMatchesCiMajor: boolean;
  };
}

export interface ToolchainMismatch {
  tool: "foundry" | "node" | "npm";
  field: string;
  ciValue: string | null;
  localValue: string | null;
  severity: "error" | "warning" | "info";
  remediation: string;
}

export interface ToolchainComparison {
  pinningLoosened: boolean;
  strictPinning: boolean;
  compatible: boolean;
  mismatches: ToolchainMismatch[];
}

export const PINNED_TOOLCHAIN: Readonly<PinnedToolchainSpec>;
export function parseForgeVersion(rawOutput: string): ForgeVersionInfo;
export function parseNodeVersion(rawOutput: string): NodeVersionInfo;
export function parseNpmVersion(rawOutput: string): NpmVersionInfo;
export function collectToolchainReport(options?: {
  exec?: (command: string, args: string[]) => string;
  packageJsonPath?: string;
  expectedFoundryVersion?: string;
  expectedCiNodeMajor?: number;
  forgeVersionOutput?: string;
  nodeVersionOutput?: string;
  npmVersionOutput?: string;
  capturedAt?: string;
  platform?: string;
  arch?: string;
}): ToolchainReport;
export function compareToolchainReports(
  ciReport: ToolchainReport,
  localReport: ToolchainReport,
): ToolchainComparison;
