import type { RecordedBefore } from "../../answers";
import { BACKEND_DIR } from "../paths";
import { optionalBoolean } from "../workers";

// Where `build:worker` writes the bundle; base's root .gitignore lists dist/,
// which git matches at any depth.
export const DEFAULT_BUILD_OUTDIR = "dist";

export const DEFAULT_BUILD_OUTDIR_PER_ENVIRONMENT = true;

/** backend-workers before 0.3.0 wrote every environment's build to the one directory. */
export const BUILD_OUTDIR_PER_ENVIRONMENT_RECORDED_BEFORE: RecordedBefore<boolean> =
  { version: "0.3.0", value: false };

export const BUILD_OUTDIR_ANSWER = "buildOutdir";
export const BUILD_OUTDIR_PER_ENVIRONMENT_ANSWER = "buildOutdirPerEnvironment";

const SEGMENT = "(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+";

export const BUILD_OUTDIR_PATTERN = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*$`);

export const BUILD_OUTDIR_FORMAT = `a directory relative to ${BACKEND_DIR}: letters, digits, . _ - separated by /, with no . or .. segment (e.g. dist, build/worker)`;

export interface BuildOutput {
  readonly outdir: string;
  /** Each environment's build goes to `<outdir>/<env>`; otherwise all share `outdir`. */
  readonly perEnvironment: boolean;
}

/** What 0.2.0 generated: every environment's build in `dist`. */
export const SHARED_BUILD_OUTPUT: BuildOutput = {
  outdir: DEFAULT_BUILD_OUTDIR,
  perEnvironment: false,
};

/** The answers checked, since they come back untyped from the manifest. */
export function resolveBuildOutput(
  owner: string,
  answers: Readonly<Record<string, unknown>>,
): BuildOutput {
  const outdir = answers[BUILD_OUTDIR_ANSWER] ?? DEFAULT_BUILD_OUTDIR;
  if (typeof outdir !== "string" || !BUILD_OUTDIR_PATTERN.test(outdir)) {
    throw new Error(
      `${owner}: ${BUILD_OUTDIR_ANSWER} must be ${BUILD_OUTDIR_FORMAT}, not ${String(outdir)}.`,
    );
  }
  const perEnvironment =
    optionalBoolean(
      `${owner}: ${BUILD_OUTDIR_PER_ENVIRONMENT_ANSWER}`,
      answers[BUILD_OUTDIR_PER_ENVIRONMENT_ANSWER],
    ) ?? DEFAULT_BUILD_OUTDIR_PER_ENVIRONMENT;
  return { outdir, perEnvironment };
}

export function buildOutdirFor(
  output: BuildOutput,
  environment: string | undefined,
): string {
  if (environment === undefined || !output.perEnvironment) return output.outdir;
  return `${output.outdir}/${environment}`;
}

/** An outdir under a `dist` directory is already ignored by the root .gitignore. */
export function isRootIgnored(outdir: string): boolean {
  return outdir.split("/").includes(DEFAULT_BUILD_OUTDIR);
}
