import {
  bumpTo,
  type PendingBump,
  rangeFloor,
  sortBumps,
  stillNeeded,
} from "./bump-target";
import type { Manifest } from "./manifest";
import type { Module } from "./module";
import { renderProject } from "./render";
import type { RunCommit } from "./runner";
import {
  addedSpecs,
  commandWorkspace,
  isBunAdd,
  type PendingInstall,
  specName,
  specRange,
} from "./upgrade-installs";

export {
  bumpTo,
  type PendingBump,
  RANGE_OPERATORS,
  type RangeFloor,
  type RangeOperator,
  rangeFloor,
  sortBumps,
} from "./bump-target";

interface Required {
  version: string;
  modules: Set<string>;
}

/** Workspace, then package name, to the highest minimum the render asks for. */
type RequiredByWorkspace = Map<string, Map<string, Required>>;

export interface PendingBumpsInput {
  commits: readonly RunCommit[];
  renderDir: string;
  cwd: string;
  /** Package scopes whose ranges are raised, e.g. `@acme`; others are never bumped. */
  scopes: readonly string[];
  /** Packages whose bumps are marked `pinned`; none by default. */
  pinned?: readonly string[];
}

function inScopes(name: string, scopes: readonly string[]): boolean {
  return scopes.some((scope) => name.startsWith(`${scope}/`));
}

function raise(
  byName: Map<string, Required>,
  name: string,
  version: string,
  module: string,
): void {
  const current = byName.get(name);
  if (!current || Bun.semver.order(version, current.version) > 0) {
    byName.set(name, { version, modules: new Set([module]) });
    return;
  }
  if (Bun.semver.order(version, current.version) === 0) {
    current.modules.add(module);
  }
}

function requiredVersions(input: PendingBumpsInput): RequiredByWorkspace {
  const required: RequiredByWorkspace = new Map();
  for (const commit of input.commits) {
    const [actor = ""] = commit.modules;
    for (const command of commit.commands.filter(isBunAdd)) {
      const workspace = commandWorkspace(input.renderDir, command);
      const byName = required.get(workspace) ?? new Map<string, Required>();
      required.set(workspace, byName);
      for (const spec of addedSpecs(command)) {
        const name = specName(spec);
        const floor = rangeFloor(specRange(spec) ?? "");
        if (floor && inScopes(name, input.scopes)) {
          raise(byName, name, floor.version, actor);
        }
      }
    }
  }
  return required;
}

/**
 * Packages the render installs whose minimum is above the one the project's
 * workspace declares. Never lowers a range, and leaves alone a package the
 * workspace lacks (a pending install) or declares without a plain floor.
 */
export async function pendingBumps(
  input: PendingBumpsInput,
): Promise<PendingBump[]> {
  const bumps: PendingBump[] = [];
  const pinned = new Set(input.pinned);
  for (const [workspace, byName] of requiredVersions(input)) {
    for (const [name, needed] of byName) {
      const bump = await bumpTo(input.cwd, {
        workspace,
        name,
        minimum: needed.version,
        modules: [...needed.modules].sort(),
        pinned: pinned.has(name),
      });
      if (bump) bumps.push(bump);
    }
  }
  return sortBumps(bumps);
}

/**
 * The bumps still needed against the workspaces as they are now, after
 * something else (an apply's own `bun add`, a written package.json) may
 * have moved a range: never one that would lower it.
 */
export async function refreshBumps(
  cwd: string,
  bumps: readonly PendingBump[],
): Promise<PendingBump[]> {
  const pending: PendingBump[] = [];
  for (const bump of bumps) {
    const refreshed = await stillNeeded(cwd, bump);
    if (refreshed) pending.push(refreshed);
  }
  return pending;
}

/**
 * One `bun add` per workspace for the unpinned bumps; Bun rewrites the entry
 * in the one dependency group that lists it. A `byHand` bump (a package in
 * several groups) is never run: `bun add` would rewrite one group only.
 */
export function bumpInstalls(bumps: readonly PendingBump[]): PendingInstall[] {
  const byWorkspace = new Map<string, PendingInstall>();
  for (const bump of bumps.filter((b) => !b.pinned && !b.byHand)) {
    const install = byWorkspace.get(bump.workspace) ?? {
      workspace: bump.workspace,
      dev: false,
      specs: [],
    };
    install.specs.push(`${bump.name}@${bump.range}`);
    byWorkspace.set(bump.workspace, install);
  }
  return [...byWorkspace.values()];
}

export interface PlanBumpsOptions {
  cwd: string;
  /** The modules to render, with their recorded answers. */
  manifest: Manifest;
  modules: readonly Module[];
  scopes: readonly string[];
  /** Defaults to the manifest's `pinned`. */
  pinned?: readonly string[];
}

/** The root, then every workspace a render's `bun add` ran in. */
export function renderedWorkspaces(
  commits: readonly RunCommit[],
  renderDir: string,
): string[] {
  const workspaces = new Set(["."]);
  for (const commit of commits) {
    for (const command of commit.commands.filter(isBunAdd)) {
      workspaces.add(commandWorkspace(renderDir, command));
    }
  }
  return [...workspaces];
}

/**
 * Renders the manifest's modules and returns the bumps their installs call
 * for. Module floors are checked apart (`checkFloors`), since they need no
 * render and must hold when a render fails.
 */
export async function planRangeBumps(
  opts: PlanBumpsOptions,
): Promise<PendingBump[]> {
  const render = await renderProject({
    manifest: opts.manifest,
    modules: opts.modules,
    projectDir: opts.cwd,
  });
  try {
    return await pendingBumps({
      commits: render.commits,
      renderDir: render.dir,
      cwd: opts.cwd,
      scopes: opts.scopes,
      pinned: opts.pinned ?? opts.manifest.pinned,
    });
  } finally {
    await render.dispose();
  }
}
