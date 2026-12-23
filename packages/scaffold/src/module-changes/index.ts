import type { Ctx } from "../ctx";
import type { Manifest } from "../manifest";
import type { Module } from "../module";
import { isSemverVersion } from "../version";
import { noteHandler } from "./adapters/note";
import {
  type ChangeReport,
  MODULE_CHANGE_KIND,
  MODULE_CHANGE_KINDS,
  type ModuleChange,
} from "./port";

export * from "./port";

/** A change a module shipped after the version the project records for it. */
export interface PendingChange {
  readonly module: string;
  readonly recorded: string;
  readonly change: ModuleChange;
}

export class ModuleChangeShapeError extends Error {
  constructor(
    readonly moduleId: string,
    reason: string,
  ) {
    super(`Module "${moduleId}" declares a malformed change: ${reason}`);
    this.name = "ModuleChangeShapeError";
  }
}

export function reportChange(change: ModuleChange): ChangeReport {
  switch (change.kind) {
    case MODULE_CHANGE_KIND.note:
      return noteHandler.report(change);
  }
}

export async function applyChange(
  change: ModuleChange,
  ctx: Ctx,
): Promise<void> {
  switch (change.kind) {
    case MODULE_CHANGE_KIND.note:
      await noteHandler.apply(change, ctx);
      return;
  }
}

function checkChange(moduleId: string, change: ModuleChange): void {
  if (!MODULE_CHANGE_KINDS.includes(change.kind)) {
    throw new ModuleChangeShapeError(
      moduleId,
      `kind must be one of ${MODULE_CHANGE_KINDS.join(", ")}, not "${String(change.kind)}"`,
    );
  }
  if (typeof change.summary !== "string" || change.summary === "") {
    throw new ModuleChangeShapeError(
      moduleId,
      "summary must be a non-empty string",
    );
  }
  if (!isSemverVersion(change.version)) {
    throw new ModuleChangeShapeError(
      moduleId,
      `version must be a version such as 1.2.0, not "${change.version}"`,
    );
  }
}

/**
 * A change is pending when the project records the module below the
 * change's version and the module itself is at or above it. A recorded
 * version that is not a version (hand-edited) counts as older than every
 * change.
 */
function isPending(change: ModuleChange, recorded: string, current: string) {
  const reached = Bun.semver.order(change.version, current) <= 0;
  if (!isSemverVersion(recorded)) return reached;
  return reached && Bun.semver.order(recorded, change.version) < 0;
}

/** The changes of every applied module (or of `only`), by module then version. */
export function pendingChanges(
  modules: readonly Module[],
  manifest: Pick<Manifest, "modules">,
  only?: readonly string[],
): PendingChange[] {
  const pending: PendingChange[] = [];
  for (const module of modules) {
    const recorded = manifest.modules[module.id]?.version;
    if (recorded === undefined) continue;
    if (only?.length && !only.includes(module.id)) continue;
    const changes = [...(module.changes ?? [])];
    for (const change of changes) checkChange(module.id, change);
    changes.sort((a, b) => Bun.semver.order(a.version, b.version));
    for (const change of changes) {
      if (!isPending(change, recorded, module.version)) continue;
      pending.push({ module: module.id, recorded, change });
    }
  }
  return pending;
}
