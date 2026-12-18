export type ResolutionModeSpec =
  | {
      readonly mode: string;
      readonly supported: true;
      readonly module: string;
      readonly moduleResolution: string;
    }
  | {
      readonly mode: string;
      readonly supported: false;
      readonly reason: string;
    };

export const SUPPORTED_RESOLUTION_MODES: Readonly<Record<string, Readonly<Record<string, string>>>>;

export const UNSUPPORTED_RESOLUTION_MODES: Readonly<Record<string, string>>;

export function resolveModeSpec(mode: unknown): ResolutionModeSpec;

export function resolveMinimumCompiler(root?: string): { declared: string; tscPath: string };

export interface ConsumerTsconfig {
  readonly compilerOptions: {
    readonly target: string;
    readonly lib: readonly string[];
    readonly module: string;
    readonly moduleResolution: string;
    readonly strict: boolean;
    readonly noEmit: boolean;
    readonly skipLibCheck: boolean;
    readonly types: readonly string[];
  };
  readonly include: readonly string[];
}

export function buildConsumerTsconfig(spec: ResolutionModeSpec): ConsumerTsconfig;

export function verifyExportModes(
  files: Map<string, Buffer | string>,
  options?: { modes?: readonly string[]; root?: string },
): {
  compiler: string;
  supported: Array<{ mode: string; status: string; resolvedCount: number }>;
  unsupported: Array<{ mode: string; status: string; reason: string }>;
};
