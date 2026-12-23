import { isSemverVersion } from "./version";

/** Where an ejected package's source came from: the anbase repo at the version's release tag, or a local clone of it. */
export const EJECT_SOURCES = ["git-ref", "local-checkout"] as const;
export type EjectSource = (typeof EJECT_SOURCES)[number];
export const EJECT_SOURCE = {
  gitRef: "git-ref",
  localCheckout: "local-checkout",
} as const satisfies Record<string, EjectSource>;

/**
 * What an ejected copy's `exports` point at: `source` rewrites them to its
 * TypeScript, `dist` leaves the published build entries for the project's
 * own build.
 */
export const EJECT_EXPORTS_MODES = ["source", "dist"] as const;
export type EjectExportsMode = (typeof EJECT_EXPORTS_MODES)[number];
export const EJECT_EXPORTS_MODE = {
  source: "source",
  dist: "dist",
} as const satisfies Record<string, EjectExportsMode>;

/** The package manager whose workspaces, lockfile and installs eject drives. */
export const WORKSPACE_MANAGERS = ["bun"] as const;
export type WorkspaceManager = (typeof WORKSPACE_MANAGERS)[number];
export const WORKSPACE_MANAGER = {
  bun: "bun",
} as const satisfies Record<string, WorkspaceManager>;

/** The root package.json field that forces every dependent onto the copy: npm's `overrides` or yarn's `resolutions`. */
export const LINK_STRATEGIES = ["overrides", "resolutions"] as const;
export type LinkStrategy = (typeof LINK_STRATEGIES)[number];
export const LINK_STRATEGY = {
  overrides: "overrides",
  resolutions: "resolutions",
} as const satisfies Record<string, LinkStrategy>;

/** One package the project took ownership of with `anbase eject`. */
export interface EjectedEntry {
  /** The published version the copy was taken from. */
  version: string;
  /** The commit that version was released from: the base `upstream` diffs against. */
  gitRef: string;
  /** The installed tarball's integrity from the lockfile, when it recorded one. */
  integrity?: string;
  /** The workspace member holding the copy, relative to the project root. */
  dir: string;
  source: EjectSource;
  /** The git repository (URL or local path) the source was read from. */
  repo: string;
  exports: EjectExportsMode;
  manager: WorkspaceManager;
  link: LinkStrategy;
  /** Hash of the copy as eject wrote it, so local edits are known offline. */
  contentHash: string;
  /** Set when eject added the package to `pinned`; reattach removes it again. */
  pinned?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(
  set: readonly T[],
  value: unknown,
): T | undefined {
  return set.find((item) => item === value);
}

function text(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === "string" ? value : undefined;
}

type RecordedFields = Omit<EjectedEntry, "integrity" | "pinned">;
type ReadFields = {
  [K in keyof RecordedFields]: RecordedFields[K] | undefined;
};

function isComplete(fields: ReadFields): fields is RecordedFields {
  return Object.values(fields).every((value) => value !== undefined);
}

/** The entry, or `null` when it does not have the recorded shape. */
export function parseEjectedEntry(raw: unknown): EjectedEntry | null {
  if (!isRecord(raw)) return null;
  const fields: ReadFields = {
    version: text(raw, "version"),
    gitRef: text(raw, "gitRef"),
    dir: text(raw, "dir"),
    repo: text(raw, "repo"),
    contentHash: text(raw, "contentHash"),
    source: oneOf(EJECT_SOURCES, raw.source),
    exports: oneOf(EJECT_EXPORTS_MODES, raw.exports),
    manager: oneOf(WORKSPACE_MANAGERS, raw.manager),
    link: oneOf(LINK_STRATEGIES, raw.link),
  };
  if (!isComplete(fields) || !isSemverVersion(fields.version)) return null;
  return {
    ...fields,
    integrity: text(raw, "integrity"),
    pinned: raw.pinned === true ? true : undefined,
  };
}
