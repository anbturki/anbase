import { join } from "node:path";
import { BOOLEAN_FLAG } from "../argv";
import { DETAIL_LEVEL, type DetailLevel } from "../commands/flags";
import type { CliNextStep } from "../contract/cli-error";
import { CLI_COMMAND } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";

/** A diff as a result reports it: the project files it touches and its size; the text only with --detail full. */
export interface PatchSummary {
  files: string[];
  bytes: number;
  text?: string;
}

const DIFF_HEADER = "diff --git ";
const SOURCE_PREFIX = "a/";
const HEADER_SEPARATOR = " b/";

/**
 * The path a `--no-renames` header names, which repeats it as `a/<p> b/<p>`.
 * A path git had to quote is returned as git printed it.
 */
function headerPath(rest: string): string {
  if (!rest.startsWith(SOURCE_PREFIX)) return rest;
  const pathLength =
    (rest.length - SOURCE_PREFIX.length - HEADER_SEPARATOR.length) / 2;
  return rest.slice(SOURCE_PREFIX.length, SOURCE_PREFIX.length + pathLength);
}

/** The files a patch in the anbase layout changes, as paths under the project's copy. */
export function changedFiles(
  patch: string,
  subpath: string,
  localDir: string,
): string[] {
  const prefix = `${subpath}/`;
  const files: string[] = [];
  for (const line of patch.split("\n")) {
    if (!line.startsWith(DIFF_HEADER)) continue;
    const path = headerPath(line.slice(DIFF_HEADER.length));
    const inPackage = path.startsWith(prefix);
    files.push(inPackage ? join(localDir, path.slice(prefix.length)) : path);
  }
  return files;
}

export function patchSummary(
  patch: string,
  files: string[],
  detail: DetailLevel,
): PatchSummary {
  return {
    files,
    bytes: Buffer.byteLength(patch),
    text: detail === DETAIL_LEVEL.full ? patch : undefined,
  };
}

/** Next steps, from templates, each run in `cwd`; `name` is always a package name the command already validated. */
export const NEXT_STEP = {
  doctor: (cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(CLI_COMMAND.doctor),
      when: "to check every dependent resolves the copy",
    }),
  doctorLeftover: (cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(CLI_COMMAND.doctor),
      when: "to see what is left after fixing the install",
    }),
  upstream: (name: string, cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(CLI_COMMAND.upstream, name),
      when: "once the copy holds changes to send to anbase",
    }),
  reattach: (name: string, cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(CLI_COMMAND.reattach, name),
      when: "once a release holds the change",
    }),
  upstreamMissing: (name: string, cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(CLI_COMMAND.upstream, name),
      when: "to send the missing changes, then reattach once a release holds them",
    }),
  forceReattach: (name: string, cwd: string): CliNextStep =>
    nextStepIn(cwd, {
      command: cliLine(
        CLI_COMMAND.reattach,
        name,
        flagSpelling(BOOLEAN_FLAG.force),
      ),
      when: "to drop the missing changes",
    }),
} as const;
