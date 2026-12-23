import type { Ctx } from "./ctx";
import type { Manifest } from "./manifest";
import type { Answers, DeepReadonly, Module, ProjectView } from "./module";
import { ModuleApplyError, ModuleHookError, topoSort } from "./runner";
import type { ModuleWarning } from "./warnings";

/** A module's `upgrade` step, bound to the answers the upgrade records. */
export interface UpgradeHook {
  readonly module: string;
  /** What `apply` will do, from the module's `upgrade.plan`; empty when nothing. */
  readonly steps: readonly string[];
  /** What the module's `upgrade.plan` warned about. */
  readonly warnings: readonly ModuleWarning[];
  apply(ctx: Ctx): Promise<void>;
}

/** Thrown while planning when a module's `upgrade.plan` refuses; nothing has been written. */
export class UpgradeRefusedError extends Error {
  constructor(
    readonly moduleId: string,
    override readonly cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Refusing to upgrade: ${reason}`);
    this.name = "UpgradeRefusedError";
  }
}

/**
 * A module that throws while the upgrade renders (an answer it refuses) is a
 * refusal too: nothing has been written yet.
 */
export async function refusingOnModuleError<T>(
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ModuleApplyError) {
      throw new UpgradeRefusedError(err.moduleId, err.cause);
    }
    if (err instanceof ModuleHookError) {
      throw new UpgradeRefusedError(err.observerId, err.cause);
    }
    throw err;
  }
}

function appliedInOrder(
  manifest: DeepReadonly<Manifest>,
  modules: readonly Module[],
): Module[] {
  const applied = modules.filter((m) => m.id in manifest.modules);
  return topoSort(applied);
}

const NO_ANSWERS: DeepReadonly<Answers> = {};

/**
 * Runs every applied module's `upgrade.plan` against the real project, in
 * `requires` order. `project.manifest` carries the answers the upgrade
 * would record; `recorded` is the manifest as it stands, before them.
 */
export async function planUpgradeHooks(
  project: ProjectView,
  modules: readonly Module[],
  recorded?: DeepReadonly<Manifest>,
): Promise<UpgradeHook[]> {
  const hooks: UpgradeHook[] = [];
  for (const mod of appliedInOrder(project.manifest, modules)) {
    const upgrade = mod.upgrade;
    if (!upgrade) continue;
    const answers: Answers = project.manifest.modules[mod.id]?.answers ?? {};
    const before = recorded?.modules[mod.id]?.answers ?? NO_ANSWERS;
    const warned = project.warnings.length;
    let steps: readonly string[];
    try {
      steps = await upgrade.plan(project, answers, before);
    } catch (err) {
      throw new UpgradeRefusedError(mod.id, err);
    }
    hooks.push({
      module: mod.id,
      steps,
      warnings: project.warnings.slice(warned),
      apply: (ctx) => upgrade.apply(ctx, answers, before),
    });
  }
  return hooks;
}
