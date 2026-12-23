import {
  declaredFloors,
  type Manifest,
  type Module,
  type ModuleWarning,
  mergeBumps,
  type PendingBump,
  planRangeBumps,
} from "@anbase/scaffold";
import { BUMP_SCOPE_LABEL, BUMP_SCOPES, checkProjectFloors } from "../bumps";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, WARN_LABEL } from "../contract/spelling";

export interface ManifestConflict {
  /** The module we are trying to add (or a transitive require of it). */
  adding: string;
  /** A module that is already in the manifest and conflicts with `adding`. */
  conflictsWith: string;
  /** Direction: which side declared the conflict. Useful for error messages. */
  direction: "adding-declares" | "applied-declares";
}

/**
 * Find conflicts between a set of modules we're about to add and the modules
 * already recorded in the manifest. Bidirectional: an applied module's
 * `conflicts` matters as much as the new module's `conflicts`.
 *
 * Pure: takes everything as args so it's testable without disk I/O.
 */
export function findManifestConflicts(
  closure: readonly Module[],
  manifest: Manifest,
  resolveById: (id: string) => Module | undefined,
): ManifestConflict[] {
  const newcomers = closure.filter((m) => !manifest.modules[m.id]);
  const newcomerIds = new Set(newcomers.map((m) => m.id));
  const conflicts: ManifestConflict[] = [];

  // Direction 1: a newcomer declares conflicts with something already applied.
  for (const m of newcomers) {
    for (const c of m.conflicts ?? []) {
      if (manifest.modules[c]) {
        conflicts.push({
          adding: m.id,
          conflictsWith: c,
          direction: "adding-declares",
        });
      }
    }
  }

  // Direction 2: a previously-applied module declares conflicts with one of
  // the newcomers. We need to look up the applied module's definition (the
  // manifest only stores version+appliedAt+answers, not conflicts), so this
  // is best-effort: third-party applied modules that aren't bundled get
  // skipped silently.
  for (const appliedId of Object.keys(manifest.modules)) {
    const applied = resolveById(appliedId);
    if (!applied) continue;
    for (const c of applied.conflicts ?? []) {
      if (newcomerIds.has(c)) {
        conflicts.push({
          adding: c,
          conflictsWith: appliedId,
          direction: "applied-declares",
        });
      }
    }
  }

  return conflicts;
}

export interface ClosureBumps {
  bumps: PendingBump[];
  /** Floors that could not be compared, and workspaces that could not be listed. */
  warnings: readonly ModuleWarning[];
}

/**
 * Ranges the already-applied modules of the closure install higher than the
 * project declares: add skips those modules, so their `bun add` never runs.
 * The modules this run applies set their own ranges. Every module of the
 * closure, the new ones included, raises a range the project declares below
 * its floor, since a module's own install skips a declared package. Floors
 * need no render: a render that fails skips only the import bumps.
 */
export async function closureBumps(
  cwd: string,
  manifest: Manifest,
  kept: readonly Module[],
  closure: readonly Module[],
): Promise<ClosureBumps> {
  const floors = await checkProjectFloors(cwd, declaredFloors(closure));
  const imports = await keptImportBumps(cwd, manifest, kept);
  return {
    bumps: mergeBumps(imports, floors.bumps),
    warnings: floors.warnings,
  };
}

async function keptImportBumps(
  cwd: string,
  manifest: Manifest,
  kept: readonly Module[],
): Promise<PendingBump[]> {
  const modules: Manifest["modules"] = {};
  for (const m of kept) {
    const entry = manifest.modules[m.id];
    if (entry) modules[m.id] = entry;
  }
  if (!Object.keys(modules).length) return [];
  try {
    return await planRangeBumps({
      cwd,
      manifest: { ...manifest, modules },
      modules: kept,
      scopes: BUMP_SCOPES,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.log(
      colors.yellow(WARN_LABEL),
      `Could not check ${BUMP_SCOPE_LABEL} ranges (${reason}); run \`${cliLine(CLI_COMMAND.doctor)}\` after adding.`,
    );
    return [];
  }
}

// Walk the requires graph starting at rootId, returning every module that
// must exist (transitively). The caller filters out already-applied entries
// before passing the closure to the runner.
//
// Edge case: a require can be satisfied by the *manifest* alone if the
// providing module came from a previous anbase CLI version that had it bundled
// but no longer does (or a third-party module the user has since uninstalled).
// In that case `byId.get(req)` is undefined and we skip silently - the manifest
// already records the require as applied, so there is nothing to do for it.
// If the module truly is missing (i.e. not applied either), the runner's
// checkRequires will surface the gap with a clear error.
export function closureOf(
  rootId: string,
  allModules: ReadonlyArray<Module>,
): Module[] {
  const byId = new Map(allModules.map((m) => [m.id, m] as const));
  const visited = new Set<string>();
  const collected: Module[] = [];

  function walk(id: string): void {
    if (visited.has(id)) return;
    visited.add(id);
    const mod = byId.get(id);
    if (!mod) return; // see header comment - either applied already or runner will catch it
    for (const req of mod.requires ?? []) walk(req);
    collected.push(mod);
  }

  walk(rootId);
  return collected;
}
