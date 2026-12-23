import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { CTX_TARGET, createCtx, type RecordedCommand } from "./ctx";
import { exists, normalizePath, read } from "./files";
import { FILE_TOUCH_OP, type FileTouch } from "./ledger";
import { createLogger } from "./log";
import type { Manifest } from "./manifest";
import type { Module } from "./module";
import type { FileDefaults, FileOptionsByPath } from "./patch";
import { modulesByPath } from "./render";
import { type RunCommit, type RunOptions, run } from "./runner";
import {
  addedSpecs,
  commandWorkspace,
  isBunAdd,
  isDevAdd,
  type PendingInstall,
} from "./upgrade-installs";
import type { ModuleWarning, ModuleWarningSink } from "./warnings";

/** What a dry run would do to one file, in the words `ng generate --dry-run` and `nx g --dry-run` print. */
export const DRY_RUN_CHANGES = ["create", "update", "delete"] as const;
export type DryRunChange = (typeof DRY_RUN_CHANGES)[number];
export const DRY_RUN_CHANGE = {
  create: "create",
  update: "update",
  delete: "delete",
} as const satisfies Record<DryRunChange, DryRunChange>;

/** Directory names a dry run does not copy at any depth: installed packages, history, caches and build output. */
export const DRY_RUN_SKIPPED_NAMES = [
  "node_modules",
  ".git",
  ".next",
  ".open-next",
  ".turbo",
  ".wrangler",
  ".terraform",
] as const;

export interface DryRunFile {
  readonly path: string;
  readonly change: DryRunChange;
  readonly modules: readonly string[];
  /** Written once for the project's own code (an extension point). */
  readonly seeded: boolean;
}

export interface DryRunCommand {
  /** Relative to the project root; `.` for the root. */
  readonly workspace: string;
  readonly cmd: string;
  readonly args: readonly string[];
}

export interface DryRun {
  readonly files: readonly DryRunFile[];
  /** Every `bun add` the run would make. */
  readonly installs: readonly PendingInstall[];
  /** Every other command it would run (generators, formatters). */
  readonly commands: readonly DryRunCommand[];
  /** The manifest the run would write. */
  readonly manifest: Manifest;
  /** Every warning the modules recorded, each once. */
  readonly warnings: readonly ModuleWarning[];
}

export interface DryRunOptions {
  readonly cwd: string;
  readonly manifest: Manifest;
  readonly modules: readonly Module[];
  readonly run?: Omit<RunOptions, "onCommit">;
  readonly files?: FileOptionsByPath;
  readonly fileDefaults?: FileDefaults;
  /** Directory names skipped at any depth; defaults to `DRY_RUN_SKIPPED_NAMES`. */
  readonly skippedNames?: readonly string[];
  /** Directories skipped by their path from the project root, e.g. compose's data directory. None by default. */
  readonly skippedDirs?: readonly string[];
  /** Receives each warning the modules record, as it is recorded. */
  readonly onWarning?: ModuleWarningSink;
}

async function contentAt(dir: string, path: string): Promise<string | null> {
  const file = join(dir, path);
  return (await exists(file)) ? await read(file) : null;
}

function changeOf(
  before: string | null,
  after: string | null,
): DryRunChange | null {
  if (before === after) return null;
  if (before === null) return DRY_RUN_CHANGE.create;
  if (after === null) return DRY_RUN_CHANGE.delete;
  return DRY_RUN_CHANGE.update;
}

async function changeAt(
  cwd: string,
  scratch: string,
  touch: FileTouch,
): Promise<DryRunChange | null> {
  if (touch.op === FILE_TOUCH_OP.deleteTree) {
    const present = await exists(join(cwd, touch.path));
    return present ? DRY_RUN_CHANGE.delete : null;
  }
  const before = await contentAt(cwd, touch.path);
  return changeOf(before, await contentAt(scratch, touch.path));
}

/** Each touched path once, in the order first touched; a deleted tree is reported as itself. */
function touchedPaths(commits: readonly RunCommit[]): FileTouch[] {
  const seen = new Map<string, FileTouch>();
  for (const commit of commits) {
    for (const touch of commit.touches) {
      if (!seen.has(touch.path)) seen.set(touch.path, touch);
    }
  }
  return [...seen.values()];
}

async function fileChanges(
  cwd: string,
  scratch: string,
  commits: readonly RunCommit[],
): Promise<DryRunFile[]> {
  const owners = modulesByPath(commits);
  const seeded = new Set(
    commits.flatMap((commit) =>
      commit.touches
        .filter((touch) => touch.op === FILE_TOUCH_OP.seed)
        .map((touch) => touch.path),
    ),
  );
  const files: DryRunFile[] = [];
  for (const touch of touchedPaths(commits)) {
    const change = await changeAt(cwd, scratch, touch);
    if (change === null) continue;
    files.push({
      path: touch.path,
      change,
      modules: [...(owners.get(touch.path) ?? [])].sort(),
      seeded: seeded.has(touch.path),
    });
  }
  return files;
}

function splitCommands(
  scratch: string,
  recorded: readonly RecordedCommand[],
): Pick<DryRun, "installs" | "commands"> {
  const installs: PendingInstall[] = [];
  const commands: DryRunCommand[] = [];
  for (const command of recorded) {
    const workspace = commandWorkspace(scratch, command);
    if (isBunAdd(command)) {
      installs.push({
        workspace,
        dev: isDevAdd(command),
        specs: addedSpecs(command),
      });
      continue;
    }
    commands.push({ workspace, cmd: command.cmd, args: command.args });
  }
  return { installs, commands };
}

/**
 * What the scratch copy takes. Links are copied as they are
 * (`verbatimSymlinks`): resolved, a relative link would point back into the
 * project, and the render would write through it.
 */
function copiedFilter(opts: DryRunOptions): (source: string) => boolean {
  const names = new Set(opts.skippedNames ?? DRY_RUN_SKIPPED_NAMES);
  const dirs = new Set((opts.skippedDirs ?? []).map(normalizePath));
  return (source) => {
    if (source === opts.cwd) return true;
    const path = normalizePath(relative(opts.cwd, source));
    return !names.has(basename(source)) && !dirs.has(path);
  };
}

/**
 * Runs `modules` against a scratch copy of the project with a `render` ctx,
 * so nothing in the project is written and no command runs, then reports
 * what the run changed: like the staged tree `ng generate --dry-run` and
 * `nx g --dry-run` print from.
 */
export async function dryRunModules(opts: DryRunOptions): Promise<DryRun> {
  const scratch = await mkdtemp(join(tmpdir(), "anbase-dry-run-"));
  try {
    await cp(opts.cwd, scratch, {
      recursive: true,
      verbatimSymlinks: true,
      filter: copiedFilter(opts),
    });
    const ctx = await createCtx({
      cwd: scratch,
      scope: opts.manifest.scope,
      appName: opts.manifest.appName,
      preset: opts.manifest.preset,
      target: CTX_TARGET.render,
      dependencyDir: opts.cwd,
      manifest: structuredClone(opts.manifest),
      files: opts.files,
      fileDefaults: opts.fileDefaults,
      log: createLogger({ quiet: true }),
      onWarning: opts.onWarning,
    });
    const commits: RunCommit[] = [];
    await run(ctx, opts.modules, {
      ...opts.run,
      onCommit: (commit) => commits.push(commit),
    });
    return {
      files: await fileChanges(opts.cwd, scratch, commits),
      ...splitCommands(scratch, ctx.recorded),
      manifest: ctx.manifest,
      warnings: ctx.warnings,
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
