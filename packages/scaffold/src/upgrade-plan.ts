import type { Logger } from "./log";
import type { FileEntry, Manifest } from "./manifest";
import type { TemplateMerger } from "./merge";
import type { Answers, Module } from "./module";
import type { ProjectFileOptions } from "./patch";
import type { PendingBump } from "./range-bumps";
import type { RenderFormatter } from "./render";
import type { ResolutionTarget } from "./resolutions";
import type { ScopeRewrite } from "./scope";
import type { UpgradeFile } from "./upgrade-classify";
import type { DroppedFile } from "./upgrade-dropped";
import type { UpgradeHook } from "./upgrade-hooks";
import type { PendingInstall } from "./upgrade-installs";
import type { PatchedFile, UnrenderedPatch } from "./upgrade-patched";
import type { SeededFile } from "./upgrade-seeded";
import type { ModuleWarning, ModuleWarningSink } from "./warnings";

export interface UpgradePlan {
  files: UpgradeFile[];
  /**
   * What the modules' upgrade checks warned about, then what the render's
   * covered modules warned about (an apply or sibling hook of a module the
   * plan covers), each once.
   */
  warnings: readonly ModuleWarning[];
  /**
   * Files that mix module edits with foreign content, compared key by key
   * (or as text) against the render. Never filtered by `only`: an owned file
   * of any module may depend on a key another module's render adds.
   */
  patched: PatchedFile[];
  /** `patched` manifest entries the render does not produce: left as they are. */
  unrendered: UnrenderedPatch[];
  /** Project-owned extension points the render seeds; limited by `only` like owned files. */
  seeded: SeededFile[];
  /** Owned files the render no longer produces; limited by `only` like owned files. */
  dropped: DroppedFile[];
  /** Dropped files of modules `only` leaves out: reported, never acted on. */
  droppedOutsideFilter: DroppedFile[];
  /** `--keep` paths naming an owned file anbase no longer generates but would not delete anyway. */
  keepNoops: string[];
  /** `bun add` calls the render recorded whose packages the project lacks. */
  installs: PendingInstall[];
  /** Declared ranges below what the render installs (within `bumpScopes`) or below a recorded module's floor. Never filtered by `only`. */
  bumps: PendingBump[];
  /** Each covered module's version in this render, recorded on apply. */
  versions: Record<string, string>;
  /** The pinned packages, recorded on apply. */
  pinned: string[];
  /** `--adopt` paths that named no drifted file. */
  unmatchedAdopt: string[];
  /** `--keep`/`--take` targets that settled nothing. */
  unmatchedResolutions: ResolutionTarget[];
  /** File kinds the render recorded, folded into the manifest on apply. */
  rendered: Record<string, FileEntry>;
  /** The scope the render used, recorded on apply. */
  scope: string;
  /** Each answered module's recorded answers merged with the passed ones, recorded on apply. */
  answers: Record<string, Answers>;
  /** Patched files that still mention the old scope after a scope change. */
  staleScope: string[];
  /**
   * Every applied module's `upgrade` step, in `requires` order: run on the
   * project after `--apply` writes. Never filtered by `only`.
   */
  hooks: UpgradeHook[];
}

export interface PlanUpgradeOptions extends ProjectFileOptions {
  cwd: string;
  manifest: Manifest;
  modules: readonly Module[];
  merger: TemplateMerger;
  /** Limit the plan to files these modules own; every module is still rendered. */
  only?: readonly string[];
  /**
   * With `only`, also plan the files of modules that observe a named one and
   * any file their applies or sibling hooks wrote. Defaults to `true`;
   * `false` limits the plan to the named modules' own files.
   */
  wiring?: boolean;
  /** Package scopes (e.g. `@acme`) whose declared ranges are raised to what the render installs; none by default. */
  bumpScopes?: readonly string[];
  /** Workspaces the recorded modules' floors are checked in; by default the root and every workspace the render installs into. */
  floorWorkspaces?: readonly string[];
  /** Packages never bumped, recorded on apply; defaults to the manifest's `pinned`. */
  pinned?: readonly string[];
  /** Drifted paths to replace with the render. */
  adopt?: readonly string[];
  /** `<path>` or `<path>:<key>` of patched files whose conflicts keep the local side. */
  keep?: readonly string[];
  /** `<path>` or `<path>:<key>` of patched files whose conflicts take anbase's side. */
  take?: readonly string[];
  format?: RenderFormatter;
  /** Render with this scope instead of the manifest's; the old one counts as equivalent. */
  scope?: string;
  /** Answers merged over each module's recorded ones for the render. */
  answers?: Readonly<Record<string, Answers>>;
  /** How old-scope text is rewritten before comparing; defaults to the `<scope>/` token rule. */
  scopeRewrite?: ScopeRewrite;
  /** What modules' `upgrade.plan` steps log to. Warnings are not logged: they are in `UpgradePlan.warnings`. */
  log?: Logger;
  /** Receives each warning `UpgradePlan.warnings` reports. */
  onWarning?: ModuleWarningSink;
  /** The running CLI's version; the render reconstructs an ancestor only when the manifest records it. */
  cliVersion?: string;
}

/** Thrown by `applyUpgrade` when a patched file has a change it cannot apply safely. */
export class UpgradeBlockedError extends Error {
  constructor(readonly paths: readonly string[]) {
    super(
      `Refusing to apply: patched file(s) have changes that cannot be applied safely: ${paths.join(", ")}`,
    );
    this.name = "UpgradeBlockedError";
  }
}

export function blockedPatches(plan: UpgradePlan): PatchedFile[] {
  return plan.patched.filter((f) => f.blocked);
}
