/** A generated file's body, returned only with `--detail full`. */
export type GeneratedContent = {
  path: string;
  content: string;
};

/** `generate package`: the package, its directory and the files written (or that would be). */
export type GenerateData = {
  name?: string;
  /** Relative to the repo root. */
  dir?: string;
  files?: readonly string[];
  contents?: readonly GeneratedContent[];
  dryRun?: boolean;
  applied?: boolean;
};
