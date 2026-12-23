import { join } from "node:path";
import {
  deleteDir,
  type EjectedEntry,
  ExecError,
  MANIFEST_PATH,
  type Manifest,
  readPkg,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import { CliError, type CliNextStep, HUMAN_STYLE } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { cliErrorHint } from "../contract/hints";
import {
  cliLine,
  ERROR_LABEL,
  flagSpelling,
  WARN_LABEL,
} from "../contract/spelling";
import {
  EJECT_DEFAULTS,
  LATEST_RELEASE,
  PACKAGE_MANIFEST,
  RANGE_PREFIX,
  RANGE_STYLES,
  REATTACH_POLICY,
} from "../eject/constants";
import { EjectCommandError, EjectError } from "../eject/errors";
import { EJECT_FLAG } from "../eject/flags";
import { git } from "../eject/git";
import { assertVersion, pickOne, resolvePackageName } from "../eject/names";
import { type EjectOutput, outputFor } from "../eject/output";
import { stageLocalCopy } from "../eject/patch";
import {
  changedFiles,
  NEXT_STEP,
  type PatchSummary,
  patchSummary,
} from "../eject/result";
import { type CommandRunner, defaultRunner } from "../eject/run";
import {
  createPackageSource,
  type PackageSourcePort,
  type SourceCheckout,
} from "../eject/source";
import {
  ejectedEntry,
  forgetEjected,
  hasLocalEdits,
  requireManifest,
} from "../eject/state";
import {
  createWorkspaceManager,
  type WorkspaceManagerPort,
} from "../eject/workspace-manager";
import { withOutputOnStderr } from "../results/command-io";
import {
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  type DetailLevel,
  VALUE_FLAG,
} from "./flags";

export const REATTACH_COMMAND = CLI_COMMAND.reattach;

const PATCH_FILE = ".git/anbase-reattach.patch";

export interface ReattachOptions {
  packageName: string | undefined;
  cwd: string;
  /** The published version to depend on; `latest` (the default) asks the registry. */
  to?: string;
  range?: string;
  force: boolean;
  /** `full` adds the missing diff's text to the --json result; `summary` (the default) reports its files and size. */
  detail?: string;
  dryRun: boolean;
  /** Test seam: runs git and the package manager. */
  run?: CommandRunner;
}

interface Target {
  name: string;
  entry: EjectedEntry;
  version: string;
  source: PackageSourcePort;
  manager: WorkspaceManagerPort;
  run: CommandRunner;
  cwd: string;
  out: EjectOutput;
  warnings: string[];
}

function stage(target: Target, checkout: SourceCheckout): Promise<string> {
  return stageLocalCopy({
    run: target.run,
    manager: target.manager,
    checkout,
    localDir: join(target.cwd, target.entry.dir),
    mode: target.entry.exports,
  });
}

async function localPatch(target: Target): Promise<string> {
  const base = await target.source.atCommit(target.name, target.entry.gitRef);
  try {
    return await stage(target, base);
  } finally {
    await base.dispose();
  }
}

/**
 * `git apply -R --check` of the project's patch on the target release: it
 * succeeds only when that release already holds every changed line. Returns
 * `null` when it does, else the diff from the release to the local copy.
 */
async function missingChanges(
  target: Target,
  patch: string,
): Promise<MissingDiff | null> {
  const release = await target.source.release(target.name, target.version);
  try {
    target.out.warn(release.warnings);
    target.warnings.push(...release.warnings);
    const patchPath = join(release.root, PATCH_FILE);
    await Bun.write(patchPath, patch);
    try {
      const args = ["apply", "--reverse", "--check", patchPath];
      await git(
        target.run,
        "Checking the release holds the local changes",
        args,
        release.root,
      );
      return null;
    } catch (err) {
      if (!(err instanceof EjectCommandError)) throw err;
      const text = await stage(target, release);
      return {
        text,
        files: changedFiles(text, release.subpath, target.entry.dir),
      };
    }
  } finally {
    await release.dispose();
  }
}

/** The diff from the release to the local copy, and the copy's files it touches. */
interface MissingDiff {
  text: string;
  files: string[];
}

/** The check's verdict: the diff the release lacks, and whether --force drops it. */
interface UpstreamCheck {
  missing?: MissingDiff;
  forced: boolean;
}

/** Whether the release holds the local changes; prints the refusal (or the forced warning) when it does not. */
const FORCE_FLAG = flagSpelling(BOOLEAN_FLAG.force);

/** Why a release lacking local changes refuses the reattach; human and --json output share it. */
function missingChangesMessage(target: Target): string {
  const label = `${target.name}@${target.version}`;
  return `${label} does not hold every change in ${target.entry.dir}, so reattaching would lose them.`;
}

async function checkUpstreamed(
  target: Target,
  force: boolean,
): Promise<UpstreamCheck> {
  const { out } = target;
  if ((await hasLocalEdits(target.cwd, target.entry)) === null) {
    const warning = `${target.entry.dir} holds no package.json, so there is nothing local to keep.`;
    out.warn([warning]);
    target.warnings.push(warning);
    return { forced: false };
  }
  const patch = await localPatch(target);
  if (patch === "") return { forced: false };
  const missing = await missingChanges(target, patch);
  if (missing === null) return { forced: false };
  const policy = force ? REATTACH_POLICY.force : EJECT_DEFAULTS.reattachPolicy;
  const label = `${target.name}@${target.version}`;
  if (policy === REATTACH_POLICY.force) {
    out.log(
      colors.yellow(WARN_LABEL),
      `${label} does not hold every local change; ${FORCE_FLAG} drops them. What is lost:`,
    );
    out.log(missing.text);
    return { missing, forced: true };
  }
  out.error(
    colors.red(ERROR_LABEL),
    `${missingChangesMessage(target)} The copy differs from ${label} by:`,
  );
  out.error(missing.text);
  out.error(
    `       Upstream them first (${cliLine(CLI_COMMAND.upstream, target.name)}), wait for a release, or pass ${FORCE_FLAG} to drop them.`,
  );
  return { missing, forced: false };
}

/**
 * Whether the copy's directory may be deleted: only when its package.json
 * names the package. With no package.json nothing is deleted (the directory
 * may hold anything); one naming another package refuses the reattach.
 */
async function holdsCopy(target: Target): Promise<boolean> {
  const path = join(target.cwd, target.entry.dir, PACKAGE_MANIFEST);
  if (!(await Bun.file(path).exists())) return false;
  const { name } = await readPkg(path);
  if (name !== target.name) {
    throw new EjectError(
      `${target.entry.dir} holds ${name ?? "no named package"}, not ${target.name}; refusing to delete it. Fix ${target.name}'s dir in ${MANIFEST_PATH}.`,
    );
  }
  return true;
}

async function relink(
  target: Target,
  range: string,
  manifest: Manifest,
): Promise<void> {
  const { manager, entry, name, cwd } = target;
  const declarations = (await manager.declarations(name, entry.dir)).filter(
    (d) => manager.isLinked(d),
  );
  const deleteCopy = await holdsCopy(target);
  const removeCopy = async () => {
    if (deleteCopy) await deleteDir(join(cwd, entry.dir));
  };
  await manager.detach({
    name,
    declarations,
    specFor: () => range,
    linkRange: range,
    link: entry.link,
    removeCopy,
  });
  await forgetEjected(cwd, manifest, name);
}

async function targetVersion(
  opts: ReattachOptions,
  manager: WorkspaceManagerPort,
  name: string,
): Promise<string> {
  const to = opts.to ?? EJECT_DEFAULTS.reattachTo;
  const version =
    to === LATEST_RELEASE ? await manager.latestPublished(name) : to;
  assertVersion(flagSpelling(EJECT_FLAG.to), version);
  return version;
}

/** What `anbase reattach --json` returns: the plan, and what the release lacks when it lacks anything. */
export type ReattachData = {
  package: string;
  to: string;
  range: string;
  deletes: string;
  dropsLink: string;
  missingChanges?: PatchSummary & { forced: boolean };
  dryRun: boolean;
  warnings: string[];
  next: CliNextStep[];
};

function missingChangesData(
  check: UpstreamCheck,
  detail: DetailLevel,
): ReattachData["missingChanges"] {
  if (check.missing === undefined) return undefined;
  const { text, files } = check.missing;
  return { ...patchSummary(text, files, detail), forced: check.forced };
}

function missingChangesError(target: Target): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.RELEASE_MISSING_CHANGES,
    message: missingChangesMessage(target),
    hint: cliErrorHint(CLI_ERROR_CODE.RELEASE_MISSING_CHANGES),
    next: [
      NEXT_STEP.upstreamMissing(target.name, target.cwd),
      NEXT_STEP.forceReattach(target.name, target.cwd),
    ],
    human: { style: HUMAN_STYLE.silent },
  });
}

interface Request {
  target: Target;
  manifest: Manifest;
  range: string;
  detail: DetailLevel;
}

async function readRequest(
  opts: ReattachOptions,
  run: CommandRunner,
  out: EjectOutput,
): Promise<Request> {
  const name = resolvePackageName(opts.packageName);
  const style = pickOne(
    EJECT_FLAG.range,
    RANGE_STYLES,
    opts.range,
    EJECT_DEFAULTS.reattachRange,
  );
  const detail = pickOne(
    VALUE_FLAG.detail,
    DETAIL_LEVELS,
    opts.detail,
    DEFAULT_DETAIL_LEVEL,
  );
  const manifest = await requireManifest(opts.cwd);
  const entry = await ejectedEntry(opts.cwd, manifest, name);
  const manager = createWorkspaceManager(entry.manager, opts.cwd, run);
  const version = await targetVersion(opts, manager, name);
  const target: Target = {
    name,
    entry,
    version,
    source: createPackageSource(entry.source, entry.repo, run),
    manager,
    run,
    cwd: opts.cwd,
    out,
    warnings: [],
  };
  const range = `${RANGE_PREFIX[style]}${version}`;
  return { target, manifest, range, detail };
}

async function reattach(
  opts: ReattachOptions,
  run: CommandRunner,
  out: EjectOutput,
): Promise<CommandOutcome<ReattachData>> {
  const { target, manifest, range, detail } = await readRequest(opts, run, out);
  const { name, entry } = target;
  const check = await checkUpstreamed(target, opts.force);
  const data: ReattachData = {
    package: name,
    to: target.version,
    range,
    deletes: entry.dir,
    dropsLink: `${entry.link}.${name}`,
    missingChanges: missingChangesData(check, detail),
    dryRun: opts.dryRun,
    warnings: target.warnings,
    next: [],
  };
  if (check.missing && !check.forced) {
    return { data, failure: missingChangesError(target) };
  }
  out.log(
    `Reattach ${name}: delete ${entry.dir}, drop ${entry.link}.${name}, depend on ${range}.`,
  );
  if (opts.dryRun) {
    out.log(colors.dim("Dry run: nothing changed."));
    return { data };
  }
  try {
    await relink(target, range, manifest);
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    throw new CliError({
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: `${err.message}. Fix the cause and install again; ${cliLine(CLI_COMMAND.doctor)} shows what is left.`,
      next: [NEXT_STEP.doctorLeftover(target.cwd)],
      cause: err,
    });
  }
  out.log(colors.green("Done."), `${name} comes from the registry again.`);
  return { data };
}

/** Throws a typed error for a refusal; a release lacking local changes is the outcome's failure, with the plan as data. */
export function reattachCommand(
  opts: ReattachOptions,
  io: CommandIo,
): Promise<CommandOutcome<ReattachData>> {
  const base = opts.run ?? defaultRunner;
  const run = io.json ? withOutputOnStderr(base) : base;
  return reattach(opts, run, outputFor(io));
}
