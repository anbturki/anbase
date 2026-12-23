import type { Manifest } from "./manifest";
import type { Module } from "./module";
import { modulesByPath } from "./render";
import type { RunCommit } from "./runner";

/** Which files a plan covers, and which modules' versions `--apply` records. */
export interface UpgradeScope {
  /** Every module whose owned and seeded files the plan covers in full. */
  readonly modules: ReadonlySet<string>;
  covers(path: string, owner: string): boolean;
}

export interface UpgradeScopeInput {
  manifest: Manifest;
  modules: readonly Module[];
  /** What each apply and sibling hook of the render wrote. */
  commits: readonly RunCommit[];
  /** The module filter; `undefined` covers every applied module. */
  only?: readonly string[];
  /** Also cover the modules wired to the filter; see `PlanUpgradeOptions.wiring`. */
  wiring: boolean;
}

function observersOf(
  named: ReadonlySet<string>,
  input: UpgradeScopeInput,
): string[] {
  return input.modules
    .filter((m) => m.id in input.manifest.modules)
    .filter((m) => m.observes?.some((id) => named.has(id)))
    .map((m) => m.id);
}

/**
 * With a module filter and `wiring`, an observer of a named module is covered
 * too (its output is rendered from the named module's answers), and so is
 * any file a covered module's sibling hook wrote, whoever owns it.
 */
export function upgradeScope(input: UpgradeScopeInput): UpgradeScope {
  if (!input.only) {
    return {
      modules: new Set(Object.keys(input.manifest.modules)),
      covers: () => true,
    };
  }
  const named = new Set(input.only);
  if (!input.wiring) {
    return { modules: named, covers: (_path, owner) => named.has(owner) };
  }
  const covered = new Set([...named, ...observersOf(named, input)]);
  const writers = modulesByPath(input.commits);
  return {
    modules: covered,
    covers(path, owner) {
      if (covered.has(owner)) return true;
      const wrote = writers.get(path) ?? new Set<string>();
      return [...wrote].some((id) => covered.has(id));
    },
  };
}

/** The render's version of each covered module the project records. */
export function coveredVersions(
  scope: UpgradeScope,
  modules: readonly Module[],
): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const m of modules) {
    if (scope.modules.has(m.id)) versions[m.id] = m.version;
  }
  return versions;
}
