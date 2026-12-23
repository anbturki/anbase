import {
  KEY_FORMAT,
  KEY_FORMATS,
  type KeyLayout,
  type KeyMergeChange,
} from "../edit";
import type { TemplateMerger } from "../merge";

/** How a patched file is read: key by key in a `KEY_FORMATS` format, or as plain text. */
export const PATCH_FORMATS = [...KEY_FORMATS, "text"] as const;
export type PatchFormat = (typeof PATCH_FORMATS)[number];
export const PATCH_FORMAT = {
  ...KEY_FORMAT,
  text: "text",
} as const satisfies Record<PatchFormat, PatchFormat>;

/**
 * Where an upgrade's key merge puts a key the template added: where the
 * render has it among its siblings, or at the end of its object.
 */
export const NEW_KEY_PLACEMENTS = ["render", "end"] as const;
export type NewKeyPlacement = (typeof NEW_KEY_PLACEMENTS)[number];
export const NEW_KEY_PLACEMENT = {
  render: "render",
  end: "end",
} as const satisfies Record<NewKeyPlacement, NewKeyPlacement>;
export const DEFAULT_NEW_KEY_PLACEMENT = NEW_KEY_PLACEMENT.render;

/** The fields of a `PatchFileOptions`, for callers that read one from config. */
export const PATCH_FILE_OPTION_FIELDS = [
  "format",
  "layout",
  "newKeys",
] as const;

/** How one file is read and written, over what its name implies. */
export interface PatchFileOptions {
  /** Compare it as this format: `jsonc` for a `tsconfig.json` with comments, `text` for no key edits. */
  format?: PatchFormat;
  /**
   * Layout of the whole file whenever anbase writes it: a module's write
   * and an upgrade's key merge alike. Each field left out is read from the
   * file.
   */
  layout?: KeyLayout;
  /** Where an upgrade's key merge puts a key the template added; `render` by default. */
  newKeys?: NewKeyPlacement;
}

/** Per path from the project root, as the manifest spells it. */
export type FileOptionsByPath = Readonly<Record<string, PatchFileOptions>>;

/** The files' options a render and an upgrade use, from the project's config. */
export interface ProjectFileOptions {
  /**
   * Per path, the format, layout and new-key placement to use instead of
   * what its name implies; the render lays files out with it too.
   */
  patchFiles?: FileOptionsByPath;
  /** Project-wide `layout` and `newKeys`, under each `patchFiles` entry. */
  fileDefaults?: FileDefaults;
}

/** The fields every file takes from the project-wide options unless its own entry sets them. */
export const FILE_DEFAULT_FIELDS = ["layout", "newKeys"] as const;

/** Project-wide `layout` and `newKeys`; a file's own entry wins field by field. */
export type FileDefaults = Pick<
  PatchFileOptions,
  (typeof FILE_DEFAULT_FIELDS)[number]
>;

/**
 * - `stored`: the render `--apply` saved last time, a true common ancestor.
 * - `reconstructed`: no stored render, but every module the manifest records
 *   is still at its recorded version, so today's render with the recorded
 *   answers is the render the project got: also a true ancestor.
 * - `recorded-answers`: today's render with the answers the manifest records,
 *   which only proves that a local value equal to it was never edited.
 */
export const PATCH_BASE_SOURCES = [
  "stored",
  "reconstructed",
  "recorded-answers",
] as const;
export type PatchBaseSource = (typeof PATCH_BASE_SOURCES)[number];
export const PATCH_BASE_SOURCE = {
  stored: "stored",
  reconstructed: "reconstructed",
  recordedAnswers: "recorded-answers",
} as const satisfies Record<string, PatchBaseSource>;

const ANCESTOR_SOURCES: ReadonlySet<PatchBaseSource> = new Set([
  PATCH_BASE_SOURCE.stored,
  PATCH_BASE_SOURCE.reconstructed,
]);

/** A base that is what anbase generated, not a guess at it. */
export function isAncestor<T extends { source: PatchBaseSource }>(
  base: T | null | undefined,
): base is T {
  return base != null && ANCESTOR_SOURCES.has(base.source);
}

/**
 * How a conflict is settled without a hand edit: `keep` the local side or
 * `take` anbase's.
 */
export const RESOLUTIONS = ["keep", "take"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];
export const RESOLUTION = {
  keep: "keep",
  take: "take",
} as const satisfies Record<Resolution, Resolution>;

/** The `--keep`/`--take` choices for one patched file. */
export interface FileResolutions {
  /** Applies to every conflict in the file. */
  file?: Resolution;
  /** Per key, by `formatKeyPath`; wins over `file`. */
  keys: ReadonlyMap<string, Resolution>;
}

export const NO_RESOLUTIONS: FileResolutions = { keys: new Map() };

/** A `KeyMergeChange` between the local file and the render. */
export type KeyChange = KeyMergeChange & {
  /** How `--keep`/`--take` settled this change, when one did. */
  resolution?: Resolution;
};

export interface PatchBase {
  source: PatchBaseSource;
  text: string;
}

export interface PatchSides {
  path: string;
  local: string;
  base: PatchBase | null;
  next: string;
  /** Rewrites the scope being migrated away from; identity otherwise. */
  toScope: (text: string) => string;
  merger: TemplateMerger;
  resolutions: FileResolutions;
}

/**
 * - `unchanged`: nothing to add, update or remove.
 * - `patch`: every change applies safely; `write` holds the result.
 * - `conflict`: at least one change cannot be applied safely. `write` holds
 *   the safe ones and any taken ones for a key format; a text file gets the
 *   render only when taken.
 */
export const PATCH_STATUSES = ["unchanged", "patch", "conflict"] as const;
export type PatchStatus = (typeof PATCH_STATUSES)[number];
export const PATCH_STATUS = {
  unchanged: "unchanged",
  patch: "patch",
  conflict: "conflict",
} as const satisfies Record<PatchStatus, PatchStatus>;

export interface PatchOutcome {
  status: PatchStatus;
  /** Key-level changes; empty for a text file. */
  changes: KeyChange[];
  write?: string;
  /** Unified diff for a text file, from the local copy to what it would become. */
  diff?: string;
  /** What `--apply` stores as the next ancestor; omitted means the render. */
  base?: string;
  /** A conflict no `--keep`/`--take` settled, so `--apply` refuses. */
  blocked: boolean;
  /** The whole-file resolution a text file's conflict used. */
  resolution?: Resolution;
}

export interface PatchAdapter {
  readonly format: PatchFormat;
  plan(sides: PatchSides): Promise<PatchOutcome>;
}
