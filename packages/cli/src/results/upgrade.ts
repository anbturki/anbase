import {
  type DroppedStatus,
  formatKeyPath,
  formatKeyValue,
  isRemoval,
  KEY_CHANGE_OP,
  type KeyChange,
  type KeyChangeOp,
  type Manifest,
  type ModuleWarning,
  OWNERSHIP_MODE,
  PATCH_STATUS,
  type PatchedFile,
  type PatchStatus,
  type PendingBump,
  type PendingChange,
  type Resolution,
  reportChange,
  SEEDED_STATUS,
  type SeededStatus,
  UPGRADE_STATUS,
  type UpgradePlan,
  type UpgradeStatus,
} from "@anbase/scaffold";
import type { RecordedBeforeFill } from "../answers";
import { answerText } from "../answers";
import { DETAIL_LEVEL, type DetailLevel } from "../commands/flags";
import {
  type BumpData,
  bumpData,
  countBy,
  type InstallData,
  installData,
  type UnmetFloorData,
  type WarningData,
  warningData,
} from "./plan-parts";

export interface OwnedFileData {
  path: string;
  status: UpgradeStatus;
  module: string;
  adopted?: boolean;
  /** Overlapping hunks a `conflict` writes as inline markers. */
  conflicts?: number;
  /** `--detail full`: the two-way diff of a `drift`. */
  diff?: string;
}

export interface KeyChangeData {
  key: string;
  op: KeyChangeOp;
  /** The project's value; absent for a key the render adds. */
  local?: string;
  /** anbase's value; absent when anbase removes the key. */
  anbase?: string;
  resolution?: Resolution;
}

export interface PatchedFileData {
  path: string;
  status: PatchStatus;
  module: string;
  changes: readonly KeyChangeData[];
  /** No stored or reconstructable ancestor: a local edit reads as a conflict. */
  noBase?: boolean;
  resolution?: Resolution;
  /** A conflict no `--keep`/`--take` settled: `--apply` refuses while one is. */
  blocked?: boolean;
  /** `--detail full`: the unified diff of a text file. */
  diff?: string;
}

export interface SeededFileData {
  path: string;
  status: SeededStatus;
  module: string;
}

export interface DroppedFileData {
  path: string;
  status: DroppedStatus;
  module: string;
  /** For `renamed`: the rendered path it is the same file as. */
  sameAs?: string;
}

export interface VersionData {
  module: string;
  from: string;
  to: string;
}

export interface HookData {
  module: string;
  steps: readonly string[];
}

export interface FilledAnswerData {
  answer: string;
  value: string;
  since: string;
}

export interface ManagedUpgradeCounts {
  files: Partial<Record<UpgradeStatus, number>>;
  patched: Partial<Record<PatchStatus, number>>;
  seeded: Partial<Record<SeededStatus, number>>;
  dropped: Partial<Record<DroppedStatus, number>>;
}

/** `anbase upgrade --json` on a managed project: entries that change, plus counts of every status. */
export type ManagedUpgradeData = {
  ownership: typeof OWNERSHIP_MODE.managed;
  dryRun: boolean;
  /** `--apply` wrote the plan. */
  applied?: boolean;
  scope?: { from: string; to: string };
  files: readonly OwnedFileData[];
  patched: readonly PatchedFileData[];
  seeded: readonly SeededFileData[];
  dropped: readonly DroppedFileData[];
  /** Dropped files of modules the filter leaves out: reported, never acted on. */
  droppedOutsideFilter: readonly string[];
  /** `--detail full`: patched files the render does not produce. */
  unrendered?: readonly string[];
  versions: readonly VersionData[];
  /** The pin list `--apply` records, when it differs from the recorded one. */
  pins?: readonly string[];
  bumps: readonly BumpData[];
  bumpsSkipped?: boolean;
  /** With `FLOOR_UNMET`: files anbase no longer generates that the same run also failed to delete. */
  undeletedFiles?: readonly string[];
  /** With `FLOOR_UNMET`: each range `--apply` left below a module's floor. */
  unmetFloors?: readonly UnmetFloorData[];
  installs: readonly InstallData[];
  hooks: readonly HookData[];
  /** Files whose anbase-managed content (an AGENTS.md block) `--apply` brings current; once applied, only the files it wrote. */
  refreshes: readonly RefreshData[];
  /** Patched files `--apply` refuses to write until `--keep`/`--take` settles them. */
  blocked: readonly string[];
  /** Patched files still naming the old scope after `--scope`. */
  staleScope: readonly string[];
  /** Modules that take answers but have none recorded, rendered with their defaults. */
  defaults: readonly string[];
  /** Answers a module added later, filled with what the project rendered with. */
  recorded: readonly FilledAnswerData[];
  /** What the modules warned about: the render's, and with `--apply` the after-apply steps'. */
  warnings: readonly WarningData[];
  counts: ManagedUpgradeCounts;
};

export interface ModuleChangeData {
  module: string;
  version: string;
  summary: string;
  nextSteps: readonly string[];
}

/** `anbase upgrade --json` on a create-once project: versions, changes to make by hand, and range bumps. */
export type CreateOnceUpgradeData = {
  ownership: typeof OWNERSHIP_MODE.createOnce;
  dryRun: boolean;
  applied?: boolean;
  versions: readonly VersionData[];
  changes: readonly ModuleChangeData[];
  /** Files whose anbase-managed content `--apply` brings current (an AGENTS.md block); once applied, only the files it wrote. */
  refreshes: readonly RefreshData[];
  /** Answers a module added later, filled with what the project rendered with. */
  recorded: readonly FilledAnswerData[];
  pins?: readonly string[];
  bumps: readonly BumpData[];
  bumpsSkipped?: boolean;
  /** With `--no-bump`: modules whose floor stays unmet, so `--apply` keeps their recorded version and changes pending. */
  heldBack?: readonly string[];
  /** With `FLOOR_UNMET`: each range `--apply` left below a module's floor. */
  unmetFloors?: readonly UnmetFloorData[];
  /** What the changes' own steps warned about while `--apply` recorded them. */
  warnings: readonly WarningData[];
};

export type UpgradeData = ManagedUpgradeData | CreateOnceUpgradeData;

function keyChangeData(change: KeyChange): KeyChangeData {
  const added = change.op === KEY_CHANGE_OP.add;
  return {
    key: formatKeyPath(change.path),
    op: change.op,
    local: added ? undefined : formatKeyValue(change.local),
    anbase: isRemoval(change) ? undefined : formatKeyValue(change.next),
    resolution: change.resolution,
  };
}

function patchedData(file: PatchedFile, full: boolean): PatchedFileData {
  return {
    path: file.path,
    status: file.status,
    module: file.module,
    changes: file.changes.map(keyChangeData),
    noBase: !file.ancestor,
    resolution: file.resolution,
    blocked: file.blocked,
    diff: full ? file.diff : undefined,
  };
}

/** Versions `--apply` records that differ from the manifest's. */
export function movedVersions(
  manifest: Manifest,
  versions: Readonly<Record<string, string>>,
): VersionData[] {
  return Object.entries(versions)
    .filter(([id, version]) => manifest.modules[id]?.version !== version)
    .map(([id, to]) => ({
      module: id,
      from: manifest.modules[id]?.version ?? "",
      to,
    }));
}

/** The pin list `--apply` records, or `undefined` when it equals the recorded one. */
export function changedPins(
  manifest: Pick<Manifest, "pinned">,
  pinned: readonly string[],
): readonly string[] | undefined {
  if ((manifest.pinned ?? []).join() === pinned.join()) return undefined;
  return pinned;
}

function filledData(fills: readonly RecordedBeforeFill[]): FilledAnswerData[] {
  return fills.map(({ moduleId, key, value, since }) => ({
    answer: `${moduleId}.${key}`,
    value: answerText(value),
    since,
  }));
}

export interface ManagedUpgradeInput {
  plan: UpgradePlan;
  manifest: Manifest;
  apply: boolean;
  skipBumps: boolean;
  blocked: readonly PatchedFile[];
  defaults: readonly string[];
  fills: readonly RecordedBeforeFill[];
  refreshes: readonly RefreshData[];
  detail: DetailLevel;
}

function ownedFiles(plan: UpgradePlan, full: boolean): OwnedFileData[] {
  return plan.files
    .filter((file) => full || file.status !== UPGRADE_STATUS.unchanged)
    .map((file) => ({
      path: file.path,
      status: file.status,
      module: file.module,
      adopted: file.adopted,
      conflicts: file.conflicts || undefined,
      diff: full ? file.diff : undefined,
    }));
}

function seededFiles(plan: UpgradePlan, full: boolean): SeededFileData[] {
  return plan.seeded
    .filter((file) => full || file.status !== SEEDED_STATUS.present)
    .map((file) => ({
      path: file.path,
      status: file.status,
      module: file.module,
    }));
}

function droppedFiles(plan: UpgradePlan): DroppedFileData[] {
  return plan.dropped.map((file) => ({
    path: file.path,
    status: file.status,
    module: file.module,
    sameAs: file.sameAs,
  }));
}

export function managedUpgradeData(
  input: ManagedUpgradeInput,
): ManagedUpgradeData {
  const { plan, manifest } = input;
  const full = input.detail === DETAIL_LEVEL.full;
  const scopeMoved = plan.scope !== manifest.scope;
  return {
    ownership: OWNERSHIP_MODE.managed,
    dryRun: !input.apply,
    scope: scopeMoved ? { from: manifest.scope, to: plan.scope } : undefined,
    files: ownedFiles(plan, full),
    patched: plan.patched
      .filter((file) => full || file.status !== PATCH_STATUS.unchanged)
      .map((file) => patchedData(file, full)),
    seeded: seededFiles(plan, full),
    dropped: droppedFiles(plan),
    droppedOutsideFilter: plan.droppedOutsideFilter.map((file) => file.path),
    unrendered: full ? plan.unrendered.map((file) => file.path) : undefined,
    versions: movedVersions(manifest, plan.versions),
    pins: changedPins(manifest, plan.pinned),
    bumps: bumpData(plan.bumps),
    bumpsSkipped: input.skipBumps && plan.bumps.length > 0,
    installs: installData(plan.installs),
    hooks: plan.hooks
      .filter((hook) => hook.steps.length)
      .map((hook) => ({ module: hook.module, steps: hook.steps })),
    refreshes: refreshData(input.refreshes),
    blocked: input.blocked.map((file) => file.path),
    staleScope: plan.staleScope,
    defaults: input.defaults,
    recorded: filledData(input.fills),
    warnings: warningData(plan.warnings),
    counts: {
      files: countBy(plan.files),
      patched: countBy(plan.patched),
      seeded: countBy(plan.seeded),
      dropped: countBy(plan.dropped),
    },
  };
}

/** A file a module's refresh changes, and the module. */
export interface RefreshData {
  path: string;
  module: string;
}

export function refreshData(refreshes: readonly RefreshData[]): RefreshData[] {
  return refreshes.map(({ path, module }) => ({ path, module }));
}

export interface CreateOnceUpgradeInput {
  apply: boolean;
  versions: readonly VersionData[];
  changes: readonly PendingChange[];
  refreshes: readonly RefreshData[];
  fills: readonly RecordedBeforeFill[];
  manifest: Pick<Manifest, "pinned">;
  pinned: readonly string[];
  bumps: readonly PendingBump[];
  skipBumps: boolean;
  heldBack: readonly string[];
  warnings: readonly ModuleWarning[];
}

export function createOnceUpgradeData(
  input: CreateOnceUpgradeInput,
): CreateOnceUpgradeData {
  return {
    ownership: OWNERSHIP_MODE.createOnce,
    dryRun: !input.apply,
    versions: input.versions,
    changes: input.changes.map(({ module, change }) => {
      const report = reportChange(change);
      return {
        module,
        version: change.version,
        summary: report.summary,
        nextSteps: report.nextSteps,
      };
    }),
    refreshes: refreshData(input.refreshes),
    recorded: filledData(input.fills),
    pins: changedPins(input.manifest, input.pinned),
    bumps: bumpData(input.bumps),
    bumpsSkipped: input.skipBumps && input.bumps.length > 0,
    heldBack: input.heldBack,
    warnings: warningData(input.warnings),
  };
}
