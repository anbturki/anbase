import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { assertInsideProject, PathOutsideProjectError } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import { CliError, HUMAN_STYLE } from "../contract/cli-error";
import { CLI_ERROR_CODE, type CliErrorCode } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { flagSpelling } from "../contract/spelling";
import {
  buildShadcnRegistry,
  PACKAGE_EXPORT_GROUPS,
  resolveShadcnOptions,
  SHADCN_REGISTRY_OUT_DIR,
  type ShadcnRegistryOptions,
  shadcnOptionProblems,
  shadcnRegistryFiles,
  sourceItems,
} from "../registry/shadcn";
import { type RegistrySource, selectRegistrySource } from "../registry/source";
import type { ComponentRegistryData } from "../results/component-registry";
import { VALUE_FLAG } from "./flags";

export interface ComponentRegistryOptions {
  cwd: string;
  /** Relative to `cwd`, and must stay inside it; default `registry`. */
  out?: string;
  namespace?: string;
  name?: string;
  homepage?: string;
  url?: string;
  /** Replace files in `out` whose content differs. */
  force?: boolean;
  dryRun?: boolean;
  /** Injected for tests; production callers get `selectRegistrySource()`. */
  source?: RegistrySource;
}

type Outcome = CommandOutcome<ComponentRegistryData>;

const NOTHING_WRITTEN = "Nothing was written.";
const MISSING_FILE = "ENOENT";

function dataOf(
  out: string,
  files: readonly string[],
  options: ShadcnRegistryOptions,
): ComponentRegistryData {
  const { namespace, name, homepage, url } = options;
  const componentsJson =
    url === undefined ? undefined : { registries: { [namespace]: url } };
  return {
    out,
    files,
    options: { namespace, name, homepage, url },
    componentsJson,
  };
}

function refusal(
  code: CliErrorCode,
  message: string,
  param: string,
  hint?: string,
): CliError {
  return new CliError({
    code,
    message,
    param,
    hint,
    human: { style: HUMAN_STYLE.labelled },
  });
}

function optionFailure(options: ShadcnRegistryOptions): CliError | undefined {
  const [problem, ...rest] = shadcnOptionProblems(options);
  if (!problem) return undefined;
  const flag = flagSpelling(problem.option);
  const others = rest.map(({ option }) => flagSpelling(option));
  const also = others.length ? ` (also invalid: ${others.join(", ")})` : "";
  return refusal(
    CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    `${flag} ${problem.message}${also}. ${NOTHING_WRITTEN}`,
    flag,
  );
}

/** `--out` resolved inside `cwd`, symlinks followed; the refusal when it leaves. */
async function containedOut(
  cwd: string,
  out: string,
): Promise<{ dir: string; out: string } | { failure: CliError }> {
  const dir = resolve(cwd, out);
  const inside = relative(cwd, dir) || ".";
  try {
    await assertInsideProject(cwd, inside);
    return { dir, out: inside };
  } catch (err) {
    if (!(err instanceof PathOutsideProjectError)) throw err;
    const failure = refusal(
      CLI_ERROR_CODE.PATH_OUTSIDE_PROJECT,
      `${flagSpelling(VALUE_FLAG.out)} ${out} is outside the project. ${NOTHING_WRITTEN}`,
      flagSpelling(VALUE_FLAG.out),
    );
    return { failure };
  }
}

function writeFailure(path: string, err: unknown): CliError {
  const reason = err instanceof Error ? err.message : String(err);
  return refusal(
    CLI_ERROR_CODE.WRITE_FAILED,
    `Cannot write ${path}: ${reason}`,
    flagSpelling(VALUE_FLAG.out),
    "Check the directory's permissions and free space, then re-run.",
  );
}

function isMissing(err: unknown): boolean {
  return err instanceof Error && "code" in err && err.code === MISSING_FILE;
}

/** Files in `dir` that would change; unreadable ones are a write failure. */
async function changedFiles(
  dir: string,
  files: ReadonlyMap<string, string>,
): Promise<string[] | { failure: CliError }> {
  const changed: string[] = [];
  for (const [name, text] of files) {
    const path = join(dir, name);
    try {
      if ((await readFile(path, "utf8")) !== text) changed.push(name);
    } catch (err) {
      if (!isMissing(err)) return { failure: writeFailure(path, err) };
    }
  }
  return changed;
}

async function writeAll(
  dir: string,
  files: ReadonlyMap<string, string>,
): Promise<CliError | undefined> {
  try {
    await mkdir(dir, { recursive: true });
  } catch (err) {
    return writeFailure(dir, err);
  }
  for (const [name, text] of files) {
    const path = join(dir, name);
    try {
      await writeFile(path, text);
    } catch (err) {
      return writeFailure(path, err);
    }
  }
  return undefined;
}

function conflictFailure(existing: readonly string[]): CliError {
  const force = flagSpelling(BOOLEAN_FLAG.force);
  return refusal(
    CLI_ERROR_CODE.FILE_CONFLICT,
    `Already present with other content, pass ${force} to replace them (nothing was written): ${existing.join(", ")}`,
    force,
    existing.join(", "),
  );
}

function printFiles(heading: string, out: string, files: readonly string[]) {
  console.log(heading, colors.cyan(out));
  for (const file of files) console.log(`  ${file}`);
}

/**
 * Writes the shadcn-format registry built from the same items as
 * `component add`, plus the import-only package items. Run with no flags it
 * writes exactly the files `@anbase/cli` ships in its `registry/` directory.
 */
export async function componentRegistryOutcome(
  opts: ComponentRegistryOptions,
  io: CommandIo,
): Promise<Outcome> {
  const options = resolveShadcnOptions({
    namespace: opts.namespace,
    name: opts.name,
    homepage: opts.homepage,
    url: opts.url,
  });
  const cwd = resolve(opts.cwd);
  const requestedOut = opts.out ?? SHADCN_REGISTRY_OUT_DIR;
  const empty = dataOf(requestedOut, [], options);
  const invalid = optionFailure(options);
  if (invalid) return { data: empty, failure: invalid };
  const target = await containedOut(cwd, requestedOut);
  if ("failure" in target) return { data: empty, failure: target.failure };

  const registry = buildShadcnRegistry({
    copySource: await sourceItems(opts.source ?? selectRegistrySource()),
    packageExports: PACKAGE_EXPORT_GROUPS,
    options,
  });
  const files = shadcnRegistryFiles(registry);
  const data = dataOf(target.out, [...files.keys()], options);
  const changed = await changedFiles(target.dir, files);
  if ("failure" in changed) return { data, failure: changed.failure };
  if (changed.length && !opts.force) {
    return {
      data: { ...data, existing: changed },
      failure: conflictFailure(changed),
    };
  }
  if (opts.dryRun) {
    if (!io.json) printFiles("Would write", target.out, data.files);
    return { data: { ...data, dryRun: true } };
  }
  const failed = await writeAll(target.dir, files);
  if (failed) return { data, failure: failed };
  if (!io.json)
    printFiles(`Wrote ${data.files.length} files to`, target.out, []);
  return { data: { ...data, applied: true } };
}
