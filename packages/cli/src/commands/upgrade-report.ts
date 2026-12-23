import {
  type Answers,
  DROPPED_STATUSES,
  formatKeyPath,
  formatKeyValue,
  isRemoval,
  KEY_CHANGE_OP,
  type KeyChange,
  type KeyChangeOp,
  type Manifest,
  type ModuleEntry,
  PATCH_STATUS,
  PATCH_STATUSES,
  type PatchedFile,
  type PatchStatus,
  type PendingInstall,
  type Resolution,
  SEEDED_STATUSES,
  type SeededFile,
  type SeededStatus,
  type StaleRefresh,
  type UnrenderedPatch,
  UPGRADE_STATUSES,
  type UpgradeFile,
  type UpgradeHook,
  type UpgradePlan,
  type UpgradeStatus,
} from "@anbase/scaffold";
import {
  type AnswerableModule,
  answerText,
  type RecordedBeforeFill,
} from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { bumpSections, installLine, printPins } from "../bumps";
import { colors } from "../colors";
import { flagSpelling } from "../contract/spelling";
import { VALUE_FLAG } from "./flags";
import { printDropped } from "./upgrade-dropped";

const STATUS_COLOR: Record<UpgradeStatus, (text: string) => string> = {
  unchanged: colors.dim,
  "fast-forward": colors.green,
  merged: colors.cyan,
  conflict: colors.red,
  new: colors.green,
  drift: colors.yellow,
};

const PATCH_STATUS_COLOR: Record<PatchStatus, (text: string) => string> = {
  unchanged: colors.dim,
  patch: colors.green,
  conflict: colors.red,
};

const SEEDED_STATUS_COLOR: Record<SeededStatus, (text: string) => string> = {
  present: colors.dim,
  new: colors.green,
  missing: colors.yellow,
};

const CHANGE_MARK: Record<KeyChangeOp, () => string> = {
  add: () => colors.green("+"),
  update: () => colors.cyan("~"),
  remove: () => colors.magenta("-"),
  conflict: () => colors.red("!"),
};

const RESOLUTION_NOTE: Record<Resolution, () => string> = {
  keep: () => colors.yellow("kept"),
  take: () => colors.green("taken"),
};

const UNRENDERED_LABEL = "unrendered";

const STATUS_WIDTH = Math.max(
  ...[
    ...UPGRADE_STATUSES,
    ...PATCH_STATUSES,
    ...SEEDED_STATUSES,
    ...DROPPED_STATUSES,
    UNRENDERED_LABEL,
  ].map((s) => s.length),
);

const NO_BASE_LABEL = "no base";

function statusLine(file: UpgradeFile): string {
  const color = STATUS_COLOR[file.status];
  const label = color(file.status.padEnd(STATUS_WIDTH));
  const notes: string[] = [colors.dim(`(${file.module})`)];
  if (file.adopted) notes.push(colors.yellow("adopted"));
  if (file.conflicts > 0)
    notes.push(colors.red(`${file.conflicts} conflict(s)`));
  return `  ${label}  ${file.path} ${notes.join(" ")}`;
}

function changeLine(change: KeyChange): string {
  const key = formatKeyPath(change.path);
  const next = formatKeyValue(change.next);
  const pad = " ".repeat(STATUS_WIDTH + 4);
  if (change.op === KEY_CHANGE_OP.add) {
    return `${pad}${CHANGE_MARK.add()} ${key} = ${next}`;
  }
  const local = formatKeyValue(change.local);
  const anbase = isRemoval(change) ? "anbase removes it" : `anbase ${next}`;
  const line = `${pad}${CHANGE_MARK[change.op]()} ${key}: local ${local}, ${anbase}`;
  if (change.resolution === undefined) return line;
  return `${line} ${RESOLUTION_NOTE[change.resolution]()}`;
}

function unrenderedLine(file: UnrenderedPatch): string {
  const notes = [colors.dim(`(${file.module})`)];
  if (!file.ancestor) notes.push(colors.yellow(NO_BASE_LABEL));
  const label = colors.dim(UNRENDERED_LABEL.padEnd(STATUS_WIDTH));
  return `  ${label}  ${file.path} ${notes.join(" ")}`;
}

function printPatched(
  patched: readonly PatchedFile[],
  unrendered: readonly UnrenderedPatch[],
): void {
  const count = patched.length + unrendered.length;
  if (!count) return;
  console.log("");
  console.log(colors.dim(`Patched files (${count}), compared key by key:`));
  for (const file of patched) {
    const color = PATCH_STATUS_COLOR[file.status];
    const notes = [colors.dim(`(${file.module})`)];
    if (!file.ancestor) notes.push(colors.yellow(NO_BASE_LABEL));
    if (file.resolution) notes.push(RESOLUTION_NOTE[file.resolution]());
    const label = color(file.status.padEnd(STATUS_WIDTH));
    console.log(`  ${label}  ${file.path} ${notes.join(" ")}`);
    for (const change of file.changes) console.log(changeLine(change));
  }
  for (const file of unrendered) console.log(unrenderedLine(file));
  if (unrendered.length) {
    console.log(
      colors.dim(
        `  ${UNRENDERED_LABEL}: the render does not produce these (a generator the render does not run writes them), so upgrade leaves them as they are.`,
      ),
    );
  }
  if ([...patched, ...unrendered].some((file) => !file.ancestor)) {
    console.log(
      colors.dim(
        `  ${NO_BASE_LABEL}: no stored copy of what anbase last wrote, so a local edit cannot be told from an old template value and shows as a conflict; --apply stores one for every file it compares.`,
      ),
    );
  }
}

function printVersions(
  manifest: Manifest,
  versions: Record<string, string>,
): void {
  const moved = Object.entries(versions).filter(
    ([id, version]) => manifest.modules[id]?.version !== version,
  );
  if (!moved.length) return;
  console.log("");
  console.log(colors.dim(`Module versions --apply records (${moved.length}):`));
  for (const [id, version] of moved) {
    const recorded = manifest.modules[id]?.version ?? "?";
    console.log(`  ${id} ${colors.dim(`v${recorded} -> v${version}`)}`);
  }
}

function printBumps(bumps: UpgradePlan["bumps"], skipped: boolean): void {
  for (const section of bumpSections(bumps, skipped)) {
    console.log("");
    for (const line of section) console.log(line);
  }
}

function printSeeded(seeded: readonly SeededFile[]): void {
  if (!seeded.length) return;
  console.log("");
  console.log(
    colors.dim(
      `Seeded files (${seeded.length}), project-owned: written once, never changed:`,
    ),
  );
  for (const file of seeded) {
    const label = SEEDED_STATUS_COLOR[file.status](
      file.status.padEnd(STATUS_WIDTH),
    );
    console.log(`  ${label}  ${file.path} ${colors.dim(`(${file.module})`)}`);
  }
}

function printInstalls(installs: readonly PendingInstall[]): void {
  if (!installs.length) return;
  console.log("");
  console.log(colors.dim(`Installs --apply runs (${installs.length}):`));
  for (const install of installs) console.log(installLine(install));
}

function printHooks(hooks: readonly UpgradeHook[]): void {
  const planned = hooks.filter((hook) => hook.steps.length);
  if (!planned.length) return;
  console.log("");
  console.log(colors.dim("After --apply, on this project:"));
  for (const hook of planned) {
    for (const step of hook.steps) console.log(`  ${hook.module}: ${step}`);
  }
}

function printDiff(label: string, path: string, diff: string | undefined) {
  if (!diff) return;
  console.log("");
  console.log(colors.yellow(`${label}: ${path}`));
  console.log(diff.trimEnd());
}

export const DRY_RUN_LINE = `Dry run: nothing written. Re-run with ${flagSpelling(BOOLEAN_FLAG.apply)}.`;
export const NOTHING_WRITTEN = "Nothing was written or recorded.";

export function printBlocked(blocked: readonly PatchedFile[]): void {
  console.error(
    colors.red("blocked"),
    "These patched files have changes that cannot be applied safely, so --apply writes nothing:",
  );
  for (const file of blocked) console.error(`       ${file.path}`);
  console.error(
    `       Pass ${flagSpelling(VALUE_FLAG.take)} <path> to take anbase's side or ${flagSpelling(VALUE_FLAG.keep)} <path> to keep yours (<path>:<key> for one key), or make the change by hand and re-run.`,
  );
}

export function printPlan(
  plan: UpgradePlan,
  manifest: Manifest,
  skipBumps: boolean,
): void {
  const oldScope = manifest.scope;
  if (plan.scope !== oldScope) {
    console.log(colors.cyan("scope"), `${oldScope} -> ${plan.scope}`);
  }
  for (const file of plan.files) console.log(statusLine(file));
  printPatched(plan.patched, plan.unrendered);
  printSeeded(plan.seeded);
  printDropped(plan, STATUS_WIDTH);
  printVersions(manifest, plan.versions);
  printPins(manifest, plan.pinned);
  printBumps(plan.bumps, skipBumps);
  printInstalls(plan.installs);
  printHooks(plan.hooks);

  if (plan.staleScope.length > 0) {
    console.log("");
    console.log(
      colors.yellow(
        `Patched files still naming ${oldScope} (${plan.staleScope.length}); rename them by hand:`,
      ),
    );
    for (const path of plan.staleScope) console.log(`  ${path}`);
  }

  for (const file of plan.files) printDiff("drift", file.path, file.diff);
  for (const file of plan.patched) {
    printDiff(file.status, file.path, file.diff);
  }

  const counts = UPGRADE_STATUSES.map((status) => ({
    status,
    count: plan.files.filter((f) => f.status === status).length,
  })).filter((c) => c.count > 0);
  console.log("");
  console.log(counts.map((c) => `${c.count} ${c.status}`).join(", "));
}

/** A module-id filter never limits patched files, bumps or installs; say so when that shows. */
export function plannedBeyondFilter(
  plan: UpgradePlan,
  moduleIds: readonly string[],
): boolean {
  if (!moduleIds.length) return false;
  const outside = plan.patched.some(
    (f) => f.status !== PATCH_STATUS.unchanged && !moduleIds.includes(f.module),
  );
  const hooksOutside = plan.hooks.some(
    (hook) => hook.steps.length && !moduleIds.includes(hook.module),
  );
  if (outside || hooksOutside) return true;
  return Boolean(plan.installs.length || plan.bumps.length);
}

export function filterNote(
  moduleIds: readonly string[],
  wiring: boolean,
): string {
  const wired = wiring ? " and the modules wired to them" : "";
  return `Only owned files are limited to ${moduleIds.join(", ")}${wired}; patched files, range bumps, installs and after-apply steps are planned for every module.`;
}

/** An older manifest has no `answers` for a module applied with every default. */
function hasRecordedAnswers(entry: ModuleEntry | undefined): boolean {
  return entry?.answers !== undefined;
}

/** Modules that take answers but have none recorded or passed, so render with defaults. */
export function unansweredModules(
  modules: readonly AnswerableModule[],
  recorded: Record<string, ModuleEntry>,
  passed: Record<string, Answers>,
): AnswerableModule[] {
  return modules.filter(
    (m) =>
      Object.keys(m.answerSpecs ?? {}).length > 0 &&
      !hasRecordedAnswers(recorded[m.id]) &&
      !(m.id in passed),
  );
}

export function reportUnanswered(modules: readonly AnswerableModule[]): void {
  if (modules.length === 0) return;
  console.log(
    colors.yellow("defaults"),
    "No answers recorded; rendering these modules with their defaults:",
  );
  for (const m of modules) {
    for (const [key, spec] of Object.entries(m.answerSpecs ?? {})) {
      console.log(`  ${m.id}.${key}  ${colors.dim(spec.description)}`);
    }
  }
  console.log(
    colors.dim(
      "  Pass --answer <module>.<key>=<value> to render (and, with --apply, record) the real ones.",
    ),
  );
  console.log("");
}

export function reportFills(fills: readonly RecordedBeforeFill[]): void {
  if (!fills.length) return;
  console.log(
    colors.yellow("recorded"),
    "Answers added since this project's module versions, kept at what it rendered with (--apply records them):",
  );
  for (const { moduleId, key, value, since } of fills) {
    const answer = `${moduleId}.${key}`;
    console.log(
      `  ${answer}=${answerText(value)}  ${colors.dim(`recorded before ${moduleId} ${since}; --answer ${answer}=<value> changes it`)}`,
    );
  }
  console.log("");
}

/** Files whose anbase-managed content `--apply` brings current; only anbase's own part of each changes. */
export function printRefreshes(refreshes: readonly StaleRefresh[]): void {
  if (!refreshes.length) return;
  console.log("");
  console.log(
    colors.dim(
      `Content anbase keeps current --apply refreshes (${refreshes.length}); only anbase's own part of each file changes:`,
    ),
  );
  for (const { module, path } of refreshes) {
    console.log(`  ${path} ${colors.dim(`(${module})`)}`);
  }
}
