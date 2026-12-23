import type { Ctx, RecordedCommand } from "./ctx";
import type { FileTouch } from "./ledger";
import {
  forgetFile,
  forgetModule,
  recordModule,
  seededFilesOf,
} from "./manifest";
import type { Answers, Module, SiblingEvent } from "./module";
import { type OwnershipPolicy, ownershipPolicyOf } from "./ownership";
import { refreshModules } from "./refresh";
import {
  DEFAULT_SEEDED_REMOVAL,
  keptSeeded,
  recordedSeededPaths,
  restoreSeeded,
  type SeededPaths,
  type SeededRemoval,
  seededContents,
} from "./seeded-removal";
import type { UpgradeHook } from "./upgrade-hooks";
import {
  type ModuleWarning,
  SCAFFOLD_WARNING_CODE,
  SCAFFOLD_WARNING_HINTS,
} from "./warnings";

export interface RevertOptions {
  /** See `RunOptions.resolveModule` - needed to find observers of the module being removed. */
  resolveModule?: (id: string) => Module | undefined;
  /**
   * Defaults to `keep`: seeded files are restored after `revert()`, untracked.
   * `delete` deletes only the ones anbase created, never an adopted file.
   */
  seeded?: SeededRemoval;
  /**
   * The module's seeded files; defaults to the ones the manifest records,
   * which a `create-once` manifest has none of (the CLI passes its policy's).
   */
  seededPaths?: SeededPaths;
}

export class CycleError extends Error {
  constructor(readonly path: readonly string[]) {
    super(`Module dependency cycle: ${path.join(" -> ")}`);
    this.name = "CycleError";
  }
}

export class MissingDependencyError extends Error {
  constructor(
    readonly moduleId: string,
    readonly missing: string,
  ) {
    super(
      `Module "${moduleId}" requires "${missing}", which is not in the selected set`,
    );
    this.name = "MissingDependencyError";
  }
}

export class ConflictError extends Error {
  constructor(
    readonly a: string,
    readonly b: string,
  ) {
    super(
      `Modules "${a}" and "${b}" conflict and cannot be installed together`,
    );
    this.name = "ConflictError";
  }
}

/**
 * Thrown when a module's apply() throws. Wraps the original error with module
 * context so the CLI can show a clear recovery hint. Modules already applied
 * before this one are persisted in the manifest by the time this throws -
 * re-running after the user fixes the underlying issue resumes from this
 * module via the runner's skipApplied semantics.
 *
 * `appliedThisRun` names every module this same `run()` call already applied
 * before the failure - a chain of `requires` can commit several modules to
 * the manifest before the one the user actually asked for fails, and a
 * message scoped to only the failing module reads as "the tree is
 * unchanged," which is false.
 */
export class ModuleApplyError extends Error {
  constructor(
    readonly moduleId: string,
    readonly version: string,
    override readonly cause: unknown,
    readonly appliedThisRun: readonly string[] = [],
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Module "${moduleId}" (v${version}) failed during apply: ${reason}`);
    this.name = "ModuleApplyError";
  }
}

/**
 * Thrown when a module's onSiblingApplied/onSiblingReverted throws. Named
 * separately from ModuleApplyError so the CLI can say which of the two
 * modules is at fault: the sibling applied cleanly, the observer's reaction
 * to it did not.
 */
export class ModuleHookError extends Error {
  constructor(
    readonly observerId: string,
    readonly siblingId: string,
    readonly hook: "onSiblingApplied" | "onSiblingReverted",
    override readonly cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `Module "${observerId}" failed in ${hook} for sibling "${siblingId}": ${reason}`,
    );
    this.name = "ModuleHookError";
  }
}

/**
 * Thrown when a module's `upgrade.apply` fails. The upgrade's files and
 * manifest are already written; the hook is idempotent, so re-running
 * `--apply` retries it.
 */
export class UpgradeHookError extends Error {
  constructor(
    readonly moduleId: string,
    override readonly cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `Module "${moduleId}" failed after the upgrade was written: ${reason}`,
    );
    this.name = "UpgradeHookError";
  }
}

/**
 * Thrown when a module declares a sibling hook without an `observes` entry.
 * The hook would silently never fire, which is worse than refusing to run.
 */
export class ModuleObservesMissingError extends Error {
  constructor(readonly moduleId: string) {
    super(
      `Module "${moduleId}" defines a sibling hook but declares no \`observes\` ids, so the hook can never fire. Add the sibling ids it reacts to.`,
    );
    this.name = "ModuleObservesMissingError";
  }
}

/**
 * Thrown when the user asks to remove a module that doesn't expose a
 * `revert()` function. Distinguished from generic errors so the CLI can
 * show the user a clear "manual removal required" message and exit cleanly.
 */
export class ModuleNotRemovableError extends Error {
  constructor(readonly moduleId: string) {
    super(
      `Module "${moduleId}" does not implement revert() and cannot be removed automatically. Remove its files, deps, and env vars manually, then drop the entry from .anbase/manifest.json.`,
    );
    this.name = "ModuleNotRemovableError";
  }
}

/**
 * Thrown when a module's revert() throws. Mirrors ModuleApplyError - wraps
 * the underlying error with module context. The manifest is NOT updated for
 * a module whose revert() fails: the user can fix the issue, re-run
 * `anbase remove`, and the entry is still there to retry.
 */
export class ModuleRevertError extends Error {
  constructor(
    readonly moduleId: string,
    readonly version: string,
    override readonly cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Module "${moduleId}" (v${version}) failed during revert: ${reason}`);
    this.name = "ModuleRevertError";
  }
}

export function topoSort(modules: readonly Module[]): Module[] {
  const byId = new Map<string, Module>();
  for (const m of modules) {
    if (byId.has(m.id)) {
      throw new Error(`Duplicate module id: ${m.id}`);
    }
    byId.set(m.id, m);
  }

  const visited = new Set<string>();
  const stack = new Set<string>();
  const order: Module[] = [];
  const path: string[] = [];

  function visit(id: string): void {
    if (visited.has(id)) return;
    if (stack.has(id)) {
      const startIdx = path.indexOf(id);
      throw new CycleError([...path.slice(startIdx), id]);
    }
    const mod = byId.get(id);
    if (!mod) return; // caller validates with checkRequires
    stack.add(id);
    path.push(id);
    for (const req of mod.requires ?? []) {
      visit(req);
    }
    path.pop();
    stack.delete(id);
    visited.add(id);
    order.push(mod);
  }

  for (const m of modules) visit(m.id);
  return order;
}

export function checkRequires(modules: readonly Module[]): void {
  const ids = new Set(modules.map((m) => m.id));
  for (const m of modules) {
    for (const req of m.requires ?? []) {
      if (!ids.has(req)) {
        throw new MissingDependencyError(m.id, req);
      }
    }
  }
}

export function checkObserves(modules: readonly Module[]): void {
  for (const m of modules) {
    const hasHook = Boolean(m.onSiblingApplied ?? m.onSiblingReverted);
    if (hasHook && !m.observes?.length) {
      throw new ModuleObservesMissingError(m.id);
    }
  }
}

export function checkConflicts(modules: readonly Module[]): void {
  const ids = new Set(modules.map((m) => m.id));
  for (const m of modules) {
    for (const c of m.conflicts ?? []) {
      if (ids.has(c)) throw new ConflictError(m.id, c);
    }
  }
}

/**
 * A post-apply formatting pass over the whole project. Modules write JSON via
 * JSON.stringify and TS via template strings, so a formatter run at the end
 * makes every emitted file conformant with the generated project's own config
 * (import order, array inlining, line-width breaks). `onlyIfExists` gates the
 * run on a config file being present at the project root.
 */
export interface FormatterCommand {
  command: string;
  args: readonly string[];
  onlyIfExists?: string;
}

export interface RunOptions {
  /** Pre-collected answers per module id; if a module has prompt() and no entry here, prompt() is called. */
  answers?: Record<string, Answers>;
  /** Skip modules already in ctx.manifest. */
  skipApplied?: boolean;
  /**
   * Override `skipApplied` for these specific module ids - they get re-applied
   * even if already in the manifest. Used by `anbase add --force` to refresh
   * a single module without touching its requires.
   */
  forceIds?: ReadonlySet<string>;
  /** Omit to skip the post-apply formatting pass entirely. */
  formatter?: FormatterCommand;
  /**
   * Look up a module definition by id for modules that are in the manifest but
   * not in this run's set. Sibling hooks need the definition (its `observes`
   * and handlers), and the manifest only stores version/answers. Without a
   * resolver, hooks still fire for modules present in this run; previously
   * applied ones are skipped silently, the same best-effort stance
   * `findManifestConflicts` takes in the CLI layer.
   */
  resolveModule?: (id: string) => Module | undefined;
  /** Called after each module's apply and each sibling hook with what it wrote and ran. */
  onCommit?: (commit: RunCommit) => void;
}

/** One apply's, or one sibling hook's, share of a run. */
export interface RunCommit {
  /** The module that acted, then the sibling a hook reacted to. */
  modules: readonly string[];
  touches: readonly FileTouch[];
  /** Commands a `render` ctx recorded meanwhile; empty on `disk`. */
  commands: readonly RecordedCommand[];
  /** Warnings first recorded meanwhile. */
  warnings: readonly ModuleWarning[];
}

type SiblingHook = "onSiblingApplied" | "onSiblingReverted";

/** Modules in the current set take precedence over the caller's resolver. */
function resolverFor(
  modules: readonly Module[],
  fallback: ((id: string) => Module | undefined) | undefined,
): (id: string) => Module | undefined {
  const byId = new Map(modules.map((m) => [m.id, m] as const));
  return (id) => byId.get(id) ?? fallback?.(id);
}

function siblingEventFor(ctx: Ctx, id: string): SiblingEvent | undefined {
  const entry = ctx.manifest.modules[id];
  if (!entry) return undefined;
  return { id, version: entry.version, answers: entry.answers ?? {} };
}

/** Every file touch of one `run`/`revert`, in order, for the base snapshot at the end. */
type TouchLog = FileTouch[];

/** Records the touches since the last call against `actor`. */
type Commit = (actor: string, sibling?: string) => void;

function committer(
  ctx: Ctx,
  policy: OwnershipPolicy,
  log: TouchLog,
  onCommit?: (commit: RunCommit) => void,
): Commit {
  let seen = ctx.recorded.length;
  let warned = ctx.warnings.length;
  return (actor, sibling) => {
    const touches = ctx.ledger.take();
    policy.record(ctx.manifest, actor, touches);
    log.push(...touches);
    const commands = ctx.recorded.slice(seen);
    seen = ctx.recorded.length;
    const warnings = ctx.warnings.slice(warned);
    warned = ctx.warnings.length;
    const modules = sibling === undefined ? [actor] : [actor, sibling];
    onCommit?.({ modules, touches, commands, warnings });
  };
}

/**
 * Reports the touches since the last call without recording them as owned,
 * patched or seeded: what a module keeps current inside project files is
 * not a template file, so upgrade never merges or deletes it.
 */
function reporter(
  ctx: Ctx,
  onCommit?: (commit: RunCommit) => void,
): (actor: string) => void {
  let seen = ctx.recorded.length;
  let warned = ctx.warnings.length;
  return (actor) => {
    const touches = ctx.ledger.take();
    const commands = ctx.recorded.slice(seen);
    seen = ctx.recorded.length;
    const warnings = ctx.warnings.slice(warned);
    warned = ctx.warnings.length;
    onCommit?.({ modules: [actor], touches, commands, warnings });
  };
}

async function callHook(
  ctx: Ctx,
  observer: Module,
  sibling: SiblingEvent,
  hook: SiblingHook,
  commit: Commit,
): Promise<void> {
  const fn = observer[hook];
  if (!fn) return;
  ctx.log.step(`${observer.id}: reacting to ${sibling.id}`);
  try {
    await fn.call(observer, ctx, sibling);
  } catch (err) {
    throw new ModuleHookError(observer.id, sibling.id, hook, err);
  }
  commit(observer.id, sibling.id);
}

/**
 * Applied modules (other than `exceptId`) that declared an interest in
 * `subjectId`. Reads ids from the manifest, so it sees modules applied by
 * earlier runs, not just this one.
 */
function observersOf(
  ctx: Ctx,
  subjectId: string,
  resolve: (id: string) => Module | undefined,
): Module[] {
  const found: Module[] = [];
  for (const id of Object.keys(ctx.manifest.modules)) {
    if (id === subjectId) continue;
    const observer = resolve(id);
    if (observer?.observes?.includes(subjectId)) found.push(observer);
  }
  return found;
}

/**
 * Fire both directions for a module that has just been applied, so the wiring
 * does not depend on which of the pair the user installed first: observers
 * already on disk react to the newcomer, and the newcomer reacts to anything
 * it observes that is already on disk.
 */
async function fireAppliedHooks(
  ctx: Ctx,
  applied: Module,
  previousAnswers: Answers | undefined,
  resolve: (id: string) => Module | undefined,
  commit: Commit,
): Promise<void> {
  const recorded = siblingEventFor(ctx, applied.id);
  if (!recorded) return;
  const event: SiblingEvent = { ...recorded, previousAnswers };

  for (const observer of observersOf(ctx, applied.id, resolve)) {
    await callHook(ctx, observer, event, "onSiblingApplied", commit);
  }

  if (!applied.onSiblingApplied) return;
  for (const siblingId of applied.observes ?? []) {
    if (siblingId === applied.id) continue;
    const siblingEvent = siblingEventFor(ctx, siblingId);
    if (!siblingEvent) continue;
    await callHook(ctx, applied, siblingEvent, "onSiblingApplied", commit);
  }
}

export async function run(
  ctx: Ctx,
  modules: readonly Module[],
  opts: RunOptions = {},
): Promise<void> {
  checkRequires(modules);
  checkConflicts(modules);
  checkObserves(modules);
  const sorted = topoSort(modules);
  const resolve = resolverFor(modules, opts.resolveModule);
  const answers: Record<string, Answers> = { ...(opts.answers ?? {}) };

  const forceIds = opts.forceIds ?? new Set<string>();
  const isApplied = (id: string): boolean =>
    Boolean(opts.skipApplied && ctx.manifest.modules[id] && !forceIds.has(id));

  // Prompt phase
  for (const m of sorted) {
    if (isApplied(m.id)) continue;
    // Forced re-apply: re-use the recorded answers rather than re-prompting.
    // The wizard ran once already on the original apply; the manifest entry
    // is ground truth for the user's answers.
    const recorded = ctx.manifest.modules[m.id]?.answers;
    if (forceIds.has(m.id) && recorded && answers[m.id] === undefined) {
      answers[m.id] = recorded;
      continue;
    }
    if (m.prompt && answers[m.id] === undefined) {
      answers[m.id] = await m.prompt(ctx);
    } else if (answers[m.id] === undefined) {
      answers[m.id] = {};
    }
  }

  // Apply phase. The manifest is persisted after each module so a failure
  // partway through leaves a coherent partial state on disk: modules
  // that succeeded are recorded with their versions and answers, and re-running
  // (with skipApplied: true) picks up at the failed module.
  const appliedThisRun: string[] = [];
  const touchLog: TouchLog = [];
  const policy = ownershipPolicyOf(ctx.manifest);
  const commit = committer(ctx, policy, touchLog, opts.onCommit);
  // A failed run still stores bases for what the modules recorded before the
  // failure wrote: a resumed run skips those modules, so it never would.
  try {
    for (const m of sorted) {
      if (isApplied(m.id)) {
        ctx.log.info(`Skipping ${m.id} (already applied)`);
        continue;
      }
      ctx.log.step(`Applying ${m.id}`);
      const a = answers[m.id] ?? {};
      try {
        await m.apply(ctx, a);
      } catch (err) {
        throw new ModuleApplyError(m.id, m.version, err, [...appliedThisRun]);
      }
      commit(m.id);
      const previousAnswers = ctx.manifest.modules[m.id]?.answers;
      recordModule(ctx.manifest, m.id, m.version, a);
      await ctx.saveManifest();
      await fireAppliedHooks(ctx, m, previousAnswers, resolve, commit);
      await ctx.saveManifest();
      appliedThisRun.push(m.id);
    }
    await refreshModules(ctx, resolve, reporter(ctx, opts.onCommit));
    if (opts.formatter) await runFormatter(ctx, opts.formatter);
  } finally {
    await policy.syncBases(ctx, touchLog);
  }
}

async function runUpgradeHook(
  ctx: Ctx,
  hook: UpgradeHook,
  commit: Commit,
): Promise<void> {
  try {
    await hook.apply(ctx);
  } catch (err) {
    throw new UpgradeHookError(hook.module, err);
  } finally {
    commit(hook.module);
  }
}

/**
 * Runs each module's `upgrade.apply` on a disk ctx, in order, and records
 * the files they write the way an apply does, a failed hook's included.
 */
export async function runUpgradeHooks(
  ctx: Ctx,
  hooks: readonly UpgradeHook[],
): Promise<void> {
  const touchLog: TouchLog = [];
  const policy = ownershipPolicyOf(ctx.manifest);
  const commit = committer(ctx, policy, touchLog);
  try {
    for (const hook of hooks) await runUpgradeHook(ctx, hook, commit);
  } finally {
    await policy.syncBases(ctx, touchLog);
    await ctx.saveManifest();
  }
}

async function runFormatter(
  ctx: Ctx,
  formatter: FormatterCommand,
): Promise<void> {
  if (formatter.onlyIfExists && !(await ctx.exists(formatter.onlyIfExists))) {
    return;
  }
  ctx.log.step(`Formatting via ${formatter.command}`);
  try {
    await ctx.exec(formatter.command, formatter.args);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    ctx.warn({
      code: SCAFFOLD_WARNING_CODE.FORMAT_FAILED,
      message: `format step failed: ${reason}`,
      hint: SCAFFOLD_WARNING_HINTS.FORMAT_FAILED,
    });
  }
}

/**
 * Run a single module's revert() and drop its manifest entry. Refuses if the
 * module doesn't implement revert() (ModuleNotRemovableError). Dependents
 * checking lives in the CLI layer (where it can resolve sibling module defs);
 * see `findDependents`. Persists the manifest after successful revert; leaves
 * it untouched if revert throws so the user can retry.
 */
export async function revert(
  ctx: Ctx,
  module: Module,
  opts: RevertOptions = {},
): Promise<void> {
  if (!module.revert) {
    throw new ModuleNotRemovableError(module.id);
  }
  const recorded = ctx.manifest.modules[module.id]?.answers ?? {};
  const seededPaths =
    opts.seededPaths ?? recordedSeededPaths(ctx.manifest, module.id);
  const seeded = await seededContents(ctx, seededPaths);

  // Observers unwire first, while the module being removed is still on disk -
  // an observer that contributed to a file this revert() deletes would
  // otherwise be editing a file that no longer exists.
  const touchLog: TouchLog = [];
  const policy = ownershipPolicyOf(ctx.manifest);
  const commit = committer(ctx, policy, touchLog);
  const event = siblingEventFor(ctx, module.id);
  if (event) {
    const resolve = resolverFor([module], opts.resolveModule);
    for (const observer of observersOf(ctx, module.id, resolve)) {
      await callHook(ctx, observer, event, "onSiblingReverted", commit);
    }
  }

  const removal = opts.seeded ?? DEFAULT_SEEDED_REMOVAL;
  const kept = keptSeeded(seededPaths, seeded, removal);
  ctx.log.step(`Reverting ${module.id}`);
  try {
    await module.revert(ctx, recorded, {
      seeded: removal,
      keeps: (path) => kept.has(path),
    });
  } catch (err) {
    // The module stays applied, so its seeded files must still be there.
    await restoreSeeded(ctx, seeded);
    throw new ModuleRevertError(module.id, module.version, err);
  }
  for (const path of seeded.keys()) {
    if (!kept.has(path)) await ctx.deleteFile(path);
  }
  commit(module.id);
  forgetModule(ctx.manifest, module.id);
  for (const path of seededFilesOf(ctx.manifest, module.id)) {
    forgetFile(ctx.manifest, path);
  }
  await refreshModules(
    ctx,
    resolverFor([module], opts.resolveModule),
    reporter(ctx),
  );
  await policy.syncBases(ctx, touchLog);
  await restoreSeeded(ctx, kept);
  await ctx.saveManifest();
}

/**
 * Compute the list of currently-applied modules whose `requires` includes
 * `targetId`. Used by `anbase remove` to refuse a removal that would leave
 * dependents broken. The lookup is cwd-bound: it only sees modules in the
 * manifest, resolved via the supplied `resolve` function.
 */
export function findDependents(
  targetId: string,
  applied: ReadonlyArray<{ id: string; requires?: readonly string[] }>,
): string[] {
  const dependents: string[] = [];
  for (const m of applied) {
    if (m.id === targetId) continue;
    if ((m.requires ?? []).includes(targetId)) {
      dependents.push(m.id);
    }
  }
  return dependents;
}
