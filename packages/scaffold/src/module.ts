import type { Ctx } from "./ctx";
import type { Manifest } from "./manifest";
import type { ModuleChange } from "./module-changes/port";
import type { PackageFloor } from "./package-floors";
import type { SeededRemoval } from "./seeded-removal";

export const MODULE_CATEGORIES = [
  "base",
  "lint",
  "shared",
  "frontend",
  "backend",
  "db",
  "auth",
  "ui",
  "state",
  "forms",
  "i18n",
  "theme",
  "jobs",
  "cache",
  "storage",
  "email",
  "realtime",
  "analytics",
  "payments",
  "mobile",
  "devops",
] as const;

export type ModuleCategory = (typeof MODULE_CATEGORIES)[number];

export type Answers = Record<string, unknown>;

export interface SiblingEvent {
  readonly id: string;
  readonly version: string;
  readonly answers: Answers;
  /**
   * The sibling's answers recorded before this apply, on a re-apply
   * (`add --force`) only: what a hook wired last time, so it can retire what
   * the new answers no longer need.
   */
  readonly previousAnswers?: Answers;
}

/** The generated tasks a module can declare a variable on. */
export const ENV_TASKS = ["build", "dev", "typecheck", "test"] as const;

export type EnvTask = (typeof ENV_TASKS)[number];

/**
 * A variable a module's generated code needs a value for, and the tasks that
 * read it. A credential (a secret, or a URL carrying a password) must reach
 * the task without joining its cache key.
 */
export interface TaskEnvVar {
  readonly name: string;
  readonly tasks: readonly EnvTask[];
  readonly credential: boolean;
}

export type DeepReadonly<T> = T extends readonly (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/**
 * The real project, as an upgrade check may look at it: it has no way to
 * write, and `manifest` is a copy with the upgrade's answers, typed
 * read-only since nothing done to it is kept.
 */
export type ProjectView = Pick<
  Ctx,
  | "cwd"
  | "packagesRoot"
  | "scope"
  | "appName"
  | "preset"
  | "log"
  | "warn"
  | "warnings"
  | "resolve"
  | "read"
  | "exists"
  | "fileOptions"
  | "laidOut"
> & { readonly manifest: DeepReadonly<Manifest> };

/**
 * Work `anbase upgrade` cannot do in its render, which runs no commands:
 * a migration a CLI generates, say. Both steps get the answers the upgrade
 * records for this module, and every module's in the manifest, plus the
 * module's answers as the manifest recorded them before this upgrade
 * (`{}` when it recorded none; `anbase upgrade` always passes them), so a
 * step can act on what an answer change stopped generating.
 */
export interface ModuleUpgrade<A extends Answers = Answers> {
  /**
   * Runs while the upgrade is planned, with or without `--apply`, before
   * anything is written. Throw to refuse the upgrade; return one line per
   * step `apply` will take, none when there is nothing to do.
   */
  plan(
    project: ProjectView,
    answers: A,
    recorded?: DeepReadonly<Answers>,
  ): Promise<readonly string[]>;
  /**
   * Runs on the real project after `--apply` wrote every file, recorded the
   * manifest and ran the installs, in `requires` order. Runs on every
   * `--apply`, so it must be idempotent.
   */
  apply(ctx: Ctx, answers: A, recorded?: DeepReadonly<Answers>): Promise<void>;
}

/** What the removal running `revert()` does next, so a module does not advise a step it takes. */
export interface ModuleRevertContext {
  /** The removal's choice for the module's seeded files. */
  readonly seeded: SeededRemoval;
  /**
   * True when the seeded file at `path` is still on disk after the removal:
   * every one with `keep`, and with `delete` the ones the project adopted.
   */
  readonly keeps: (path: string) => boolean;
}

export interface Module<A extends Answers = Answers> {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ModuleCategory;
  readonly version: string;
  readonly requires?: readonly string[];
  readonly conflicts?: readonly string[];
  /**
   * Sibling module ids this module wants to react to. Declared rather than
   * inferred from the hooks so the runner can skip modules that don't care,
   * and so the relationship is greppable and listable rather than buried in a
   * conditional inside a handler.
   *
   * Unlike `requires`, an observed sibling need not be present: the hooks fire
   * only if it is, in either apply order.
   */
  readonly observes?: readonly string[];
  readonly defaultEnabled?: boolean;
  prompt?(ctx: Ctx): Promise<A>;
  apply(ctx: Ctx, answers: A): Promise<void>;
  /**
   * Reverse what `apply()` did: delete files it wrote, remove packages it
   * installed, comment out env vars it added, undo plugin wirings. Optional;
   * modules without `revert()` cannot be removed by `anbase remove` (the
   * command surfaces a clear error and suggests manual removal).
   *
   * Reverts must be idempotent the same way applies are: re-running on a
   * partially-reverted project (e.g. user already deleted some files by hand)
   * must succeed without throwing.
   *
   * `answers` are the same answers that were originally passed to `apply()`,
   * read back from the manifest. If a module branched on answers in `apply()`,
   * it must consult those same answers in `revert()`.
   */
  revert?(ctx: Ctx, answers: A, removal?: ModuleRevertContext): Promise<void>;

  /**
   * Wire up whatever this module contributes to `sibling`. Fires on every
   * apply of either side, in either order - nothing records that a pair has
   * already fired - so the hook must be idempotent.
   */
  onSiblingApplied?(ctx: Ctx, sibling: SiblingEvent): Promise<void>;
  /**
   * Undo what `onSiblingApplied` contributed, because `sibling` is being
   * removed while this module stays. Without it, removing a sibling leaves
   * dangling wiring behind - a compose service referenced by a `depends_on`
   * that no longer resolves, an import of an uninstalled package.
   */
  onSiblingReverted?(ctx: Ctx, sibling: SiblingEvent): Promise<void>;
  readonly upgrade?: ModuleUpgrade<A>;
  /**
   * Template changes a project that owns its files (`create-once`) takes by
   * hand: `anbase upgrade` reports each one whose version is above the
   * version the project records for this module, up to this one's.
   */
  readonly changes?: readonly ModuleChange[];
  /**
   * The lowest version of a package this module requires, whatever range it
   * installs: a security fix, say. While the module is applied, `anbase
   * add`, `upgrade` (either ownership mode) and `doctor` raise every
   * workspace that declares the package below it, and `--apply` (unless
   * `--no-bump`) fails while one stays below.
   */
  readonly floors?: readonly PackageFloor[];
  /**
   * `anbase upgrade` deletes an owned file of this module that the render
   * no longer produces while it is still as anbase wrote it. Return true to
   * keep `path` instead, e.g. a file whose removal has effects outside the
   * tree (Terraform state that still holds live resources).
   */
  retainsDropped?(path: string, answers: A): boolean;
  /**
   * Every owned file this module writes comes out of its render, so one the
   * render stops producing is stale even when only a template change (not
   * an answer) dropped it, and `anbase upgrade` deletes it while unedited.
   * Leave it unset for a module that also writes files only on disk (a
   * migration after `exec`), which no render reproduces.
   */
  readonly dropsUnrendered?: boolean;
  /**
   * The variables this module's generated code needs a value for, from its
   * recorded answers (which may lack defaults). A task runner module (the
   * CLI's `turborepo`) declares them. Throw on an invalid answer.
   */
  taskEnv?(answers: Answers, project: ProjectView): readonly TaskEnvVar[];
  /**
   * Content this module keeps current inside files the project otherwise
   * owns, such as a marked block in a shared file. Read at the end of every
   * run and removal and on a create-once `anbase upgrade --apply`, while the
   * module is applied. Returns each file's whole text as it should be, or
   * `null` to delete it; files left out are left alone. It only reads.
   */
  refresh?(project: ProjectView, answers: A): Promise<RefreshedFiles>;
}

/** Each path a refresh keeps current, with its text, or `null` to delete the file. */
export type RefreshedFiles = ReadonlyMap<string, string | null>;
