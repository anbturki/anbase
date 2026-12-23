import type { CliNextStep } from "../contract/cli-error";
import type {
  DryRunCommandData,
  DryRunFileData,
  DryRunInstallData,
} from "./dry-run";
import type { WarningData } from "./plan-parts";

/** A generated file's body, returned only with `--detail full`. */
export type GeneratedContent = {
  path: string;
  content: string;
};

/** `generate package`: the package, its directory and the files written (or that would be). */
export type PackageGenerateData = {
  name?: string;
  /** Relative to the repo root. */
  dir?: string;
  files?: readonly string[];
  contents?: readonly GeneratedContent[];
  dryRun?: boolean;
  applied?: boolean;
};

/** `generate resource`: what it writes, edits and installs, and the answers it records. */
export type ResourceGenerateData = {
  resource: string;
  files?: readonly DryRunFileData[];
  installs?: readonly DryRunInstallData[];
  commands?: readonly DryRunCommandData[];
  answers?: Readonly<Record<string, unknown>>;
  /** What to know before writing: `RESOURCE_SHARED_ROWS` for an unscoped resource anyone signed in can change. */
  warnings?: readonly WarningData[];
  /** Paths that already exist, so nothing was written. */
  existing?: readonly string[];
  contents?: readonly GeneratedContent[];
  next?: readonly CliNextStep[];
  dryRun?: boolean;
  applied?: boolean;
};

export type GenerateData = PackageGenerateData | ResourceGenerateData;
