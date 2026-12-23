import type { Ctx } from "../ctx";

/**
 * How a module delivers a template change to a project that owns its files.
 * `note` tells the project what to change by hand; a codemod kind would land
 * as a new entry here and one adapter, with no change to the callers.
 */
export const MODULE_CHANGE_KINDS = ["note"] as const;
export type ModuleChangeKind = (typeof MODULE_CHANGE_KINDS)[number];
export const MODULE_CHANGE_KIND = {
  note: "note",
} as const satisfies Record<string, ModuleChangeKind>;

export interface UpgradeNote {
  readonly kind: typeof MODULE_CHANGE_KIND.note;
  /** The module version that introduced the change: shown when the recorded version is below it. */
  readonly version: string;
  readonly summary: string;
  /** What the project does by hand, one line each. */
  readonly steps?: readonly string[];
}

export type ModuleChange = UpgradeNote;

export interface ChangeReport {
  readonly summary: string;
  /** Manual follow-up the change leaves to the project. */
  readonly nextSteps: readonly string[];
}

export interface ModuleChangeHandler<C extends ModuleChange> {
  report(change: C): ChangeReport;
  /** Runs on `anbase upgrade --apply`; must be idempotent. */
  apply(change: C, ctx: Ctx): Promise<void>;
}
