import { join, resolve } from "node:path";
import {
  assertInsideProject,
  deleteDir,
  EJECT_EXPORTS_MODES,
  EJECT_SOURCE,
  EJECT_SOURCES,
  type EjectExportsMode,
  type EjectedEntry,
  type EjectSource,
  ExecError,
  exists,
  LINK_STRATEGIES,
  type LinkStrategy,
  type Manifest,
  readPkg,
  WORKSPACE_MANAGERS,
  type WorkspaceManager,
} from "@anbase/scaffold";
import { colors } from "../colors";
import { CliError, type CliNextStep } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import { EJECT_DEFAULTS, PACKAGE_MANIFEST } from "../eject/constants";
import {
  EjectError,
  EjectInputError,
  EjectRollbackError,
} from "../eject/errors";
import { EJECT_FLAG } from "../eject/flags";
import {
  assertGitRepo,
  ejectDir,
  pickOne,
  resolvePackageName,
} from "../eject/names";
import { type EjectOutput, outputFor } from "../eject/output";
import { ejectEdits } from "../eject/package-json";
import { NEXT_STEP } from "../eject/result";
import { type CommandRunner, defaultRunner } from "../eject/run";
import { createPackageSource, type SourceCheckout } from "../eject/source";
import { recordEjected, requireManifest } from "../eject/state";
import { contentHash, copyTree, listTree } from "../eject/tree";
import {
  createWorkspaceManager,
  type Declaration,
  type InstalledPackage,
  type WorkspaceManagerPort,
} from "../eject/workspace-manager";
import { withOutputOnStderr } from "../results/command-io";

export const EJECT_COMMAND = CLI_COMMAND.eject;

export interface EjectOptions {
  packageName: string | undefined;
  cwd: string;
  source?: string;
  repo?: string;
  dir?: string;
  exports?: string;
  link?: string;
  manager?: string;
  pin: boolean;
  install: boolean;
  dryRun: boolean;
  /** Test seam: runs git and the package manager. */
  run?: CommandRunner;
}

interface EjectPlan {
  name: string;
  dir: string;
  source: EjectSource;
  repo: string;
  exports: EjectExportsMode;
  link: LinkStrategy;
  manager: WorkspaceManager;
}

function resolveRepo(
  source: EjectSource,
  repo: string | undefined,
  cwd: string,
): string {
  if (source === EJECT_SOURCE.localCheckout) {
    if (repo === undefined) {
      throw new EjectInputError(
        `${flagSpelling(EJECT_FLAG.source)} ${source} needs ${flagSpelling(EJECT_FLAG.repo)} <path to an anbase clone>.`,
      );
    }
    return resolve(cwd, repo);
  }
  return repo ?? EJECT_DEFAULTS.repo;
}

/** Every flag resolved against the defaults table, checked before anything is fetched. */
function readFlags(opts: EjectOptions, manifest: Manifest) {
  const name = resolvePackageName(opts.packageName);
  const recorded = manifest.ejected?.[name];
  if (recorded) {
    throw new EjectError(`${name} is already ejected into ${recorded.dir}.`);
  }
  const source = pickOne(
    EJECT_FLAG.source,
    EJECT_SOURCES,
    opts.source,
    EJECT_DEFAULTS.source,
  );
  const repo = resolveRepo(source, opts.repo, opts.cwd);
  assertGitRepo(flagSpelling(EJECT_FLAG.repo), repo);
  return {
    name,
    source,
    repo,
    dir: ejectDir(opts.dir, name),
    exports: pickOne(
      EJECT_FLAG.exports,
      EJECT_EXPORTS_MODES,
      opts.exports,
      EJECT_DEFAULTS.exports,
    ),
    link: pickOne(
      EJECT_FLAG.link,
      LINK_STRATEGIES,
      opts.link,
      EJECT_DEFAULTS.link,
    ),
    manager: pickOne(
      EJECT_FLAG.manager,
      WORKSPACE_MANAGERS,
      opts.manager,
      EJECT_DEFAULTS.manager,
    ),
  } satisfies EjectPlan;
}

async function assertPlace(
  cwd: string,
  plan: EjectPlan,
  manager: WorkspaceManagerPort,
): Promise<void> {
  await assertInsideProject(cwd, plan.dir);
  if (await exists(join(cwd, plan.dir))) {
    throw new EjectError(
      `${plan.dir} already exists; pick another directory with --${EJECT_FLAG.dir}.`,
    );
  }
  if (await manager.hasLink(plan.name, plan.link)) {
    throw new EjectError(
      `The root package.json already has ${plan.link}.${plan.name}; remove it before ejecting, since reattach removes the entry eject writes.`,
    );
  }
  if (!(await manager.covers(plan.dir))) {
    throw new EjectError(
      `${plan.dir} is not covered by the root package.json "workspaces", so the package manager would not link it; pick a directory they cover with --${EJECT_FLAG.dir}.`,
    );
  }
}

async function sourceVersion(
  checkout: SourceCheckout,
): Promise<string | undefined> {
  const path = join(checkout.root, checkout.subpath, PACKAGE_MANIFEST);
  return (await readPkg(path)).version;
}

interface PlanView {
  plan: EjectPlan;
  version: string;
  commit: string;
  declarations: readonly Declaration[];
  linkSpec: string;
}

/** A package.json entry eject sets to the link spec. */
export interface EjectLinkEdit {
  path: string;
  key: string;
  spec: string;
}

function linkEdits({
  plan,
  declarations,
  linkSpec,
}: PlanView): EjectLinkEdit[] {
  const root = {
    path: PACKAGE_MANIFEST,
    key: `${plan.link}.${plan.name}`,
    spec: linkSpec,
  };
  const members = declarations.map(({ workspace, field }) => ({
    path: join(workspace, PACKAGE_MANIFEST),
    key: `${field}.${plan.name}`,
    spec: linkSpec,
  }));
  return [root, ...members];
}

function printPlan(out: EjectOutput, view: PlanView): void {
  const { plan, version, commit, declarations, linkSpec } = view;
  out.log(
    `Eject ${colors.bold(plan.name)}@${version} (commit ${commit}) into ${plan.dir}`,
  );
  out.log(
    `  source: ${plan.source} (${plan.repo}), exports: ${plan.exports}, manager: ${plan.manager}`,
  );
  out.log(`  root package.json: ${plan.link}.${plan.name} = ${linkSpec}`);
  for (const { workspace } of declarations) {
    out.log(`  ${workspace}/package.json: ${plan.name} = ${linkSpec}`);
  }
}

/** What `anbase eject --json` returns: the plan, and with no `dryRun` what was written. */
export type EjectData = {
  package: string;
  version: string;
  commit: string;
  source: EjectSource;
  repo: string;
  dir: string;
  exports: EjectExportsMode;
  link: LinkStrategy;
  manager: WorkspaceManager;
  /** The declarations as they were before eject linked them. */
  declarations: Declaration[];
  links: EjectLinkEdit[];
  pinned: boolean;
  installed: boolean;
  dryRun: boolean;
  warnings: string[];
  next: CliNextStep[];
};

interface CopyRequest {
  from: string;
  to: string;
  installed: InstalledPackage;
  mode: EjectExportsMode;
}

/** Copies the package, then edits its package.json through the manager; returns the copy's hash. */
async function writeCopy(
  manager: WorkspaceManagerPort,
  request: CopyRequest,
): Promise<string> {
  const baseText = await Bun.file(join(request.from, PACKAGE_MANIFEST)).text();
  const files = await listTree(request.from);
  const edits = ejectEdits({
    baseText,
    installed: request.installed.manifest,
    mode: request.mode,
    files,
  });
  await copyTree(request.from, request.to);
  await manager.editPackage(request.to, edits);
  return contentHash(request.to);
}

interface Change {
  opts: EjectOptions;
  plan: EjectPlan;
  manager: WorkspaceManagerPort;
  checkout: SourceCheckout;
  installed: InstalledPackage;
  declarations: readonly Declaration[];
}

/**
 * Writes the copy, links it and installs; the manifest is recorded only once
 * all of that worked. A failure puts the declarations and link entry back and
 * deletes the copy, so the project is as it was.
 */
async function applyChange(change: Change, manifest: Manifest): Promise<void> {
  const { opts, plan, manager, declarations } = change;
  const copyDir = join(opts.cwd, plan.dir);
  const done = new Set<EjectStep>();
  try {
    const hash = await writeCopy(manager, {
      from: join(change.checkout.root, change.checkout.subpath),
      to: copyDir,
      installed: change.installed,
      mode: plan.exports,
    });
    done.add(EJECT_STEP.copied);
    await manager.attach(plan.name, declarations, plan.link);
    done.add(EJECT_STEP.attached);
    if (opts.install) {
      await manager.install();
      done.add(EJECT_STEP.installed);
    }
    await recordEjected(
      opts.cwd,
      manifest,
      plan.name,
      entryFor(change, hash, manifest),
    );
  } catch (err) {
    await rollBack(change, copyDir, done, err);
    throw err;
  }
}

const EJECT_STEPS = ["copied", "attached", "installed"] as const;
type EjectStep = (typeof EJECT_STEPS)[number];
const EJECT_STEP = {
  copied: "copied",
  attached: "attached",
  installed: "installed",
} as const satisfies Record<string, EjectStep>;

/** Undoes only the steps that ran; an install is undone in the manager's own detach order. */
async function rollBack(
  change: Change,
  copyDir: string,
  done: ReadonlySet<EjectStep>,
  cause: unknown,
): Promise<void> {
  const { plan, manager, declarations, installed } = change;
  const removeCopy = () => deleteDir(copyDir);
  try {
    if (done.has(EJECT_STEP.installed)) {
      await manager.detach({
        name: plan.name,
        declarations,
        specFor: (declaration) => declaration.spec,
        linkRange: installed.version,
        link: plan.link,
        removeCopy,
      });
      return;
    }
    if (done.has(EJECT_STEP.attached)) {
      await manager.restore(plan.name, declarations, plan.link);
    }
    await removeCopy();
  } catch (undoError) {
    throw new EjectRollbackError(cause, undoError, manager.lockfile);
  }
}

function entryFor(
  change: Change,
  hash: string,
  manifest: Manifest,
): EjectedEntry {
  const { opts, plan } = change;
  const alreadyPinned = manifest.pinned?.includes(plan.name) === true;
  return {
    version: change.installed.version,
    gitRef: change.checkout.commit,
    integrity: change.installed.integrity,
    dir: plan.dir,
    source: plan.source,
    repo: plan.repo,
    exports: plan.exports,
    manager: plan.manager,
    link: plan.link,
    contentHash: hash,
    pinned: opts.pin && !alreadyPinned ? true : undefined,
  };
}

interface Run {
  opts: EjectOptions;
  run: CommandRunner;
  out: EjectOutput;
}

function dataFor(view: PlanView, opts: EjectOptions, manifest: Manifest) {
  const { plan } = view;
  const alreadyPinned = manifest.pinned?.includes(plan.name) === true;
  return {
    package: plan.name,
    version: view.version,
    commit: view.commit,
    source: plan.source,
    repo: plan.repo,
    dir: plan.dir,
    exports: plan.exports,
    link: plan.link,
    manager: plan.manager,
    declarations: [...view.declarations],
    links: linkEdits(view),
    pinned: opts.pin || alreadyPinned,
    installed: opts.install && !opts.dryRun,
    dryRun: opts.dryRun,
  };
}

async function eject({ opts, run, out }: Run): Promise<EjectData> {
  const manifest = await requireManifest(opts.cwd);
  const plan = readFlags(opts, manifest);
  const manager = createWorkspaceManager(plan.manager, opts.cwd, run);
  await assertPlace(opts.cwd, plan, manager);
  const installed = await manager.installed(plan.name);
  const declarations = await manager.declarations(plan.name);
  const source = createPackageSource(plan.source, plan.repo, run);
  const checkout = await source.release(plan.name, installed.version);
  try {
    out.warn(checkout.warnings);
    const found = await sourceVersion(checkout);
    if (found !== installed.version) {
      throw new EjectError(
        `The source at ${checkout.commit} is ${plan.name}@${found ?? "(no version)"}, not the installed ${installed.version}.`,
      );
    }
    const view = {
      plan,
      version: installed.version,
      commit: checkout.commit,
      declarations,
      linkSpec: manager.linkSpec(),
    };
    printPlan(out, view);
    const data = {
      ...dataFor(view, opts, manifest),
      warnings: [...checkout.warnings],
    };
    if (opts.dryRun) {
      out.log(colors.dim("Dry run: nothing written."));
      return { ...data, next: [] };
    }
    const change = { opts, plan, manager, checkout, installed, declarations };
    await applyChange(change, manifest);
    out.log(
      colors.green("Done."),
      `Imports stay as they are. Run \`${cliLine(CLI_COMMAND.doctor)}\` to check every dependent resolves the copy.`,
    );
    return {
      ...data,
      next: [
        NEXT_STEP.doctor(opts.cwd),
        NEXT_STEP.upstream(plan.name, opts.cwd),
      ],
    };
  } finally {
    await checkout.dispose();
  }
}

/** Throws a typed error for a refusal; under --json it prints nothing and returns the plan as data. */
export async function ejectCommand(
  opts: EjectOptions,
  io: CommandIo,
): Promise<CommandOutcome<EjectData>> {
  const base = opts.run ?? defaultRunner;
  const run = io.json ? withOutputOnStderr(base) : base;
  try {
    return { data: await eject({ opts, run, out: outputFor(io) }) };
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    throw new CliError({
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: `${err.message}. Nothing was ejected: the copy is removed and package.json is as it was.`,
      cause: err,
    });
  }
}
