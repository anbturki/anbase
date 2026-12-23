/**
 * `create-once`: modules write files and the project owns every one of them
 * from then on; the manifest records only modules, versions and answers.
 * `managed`: anbase records each file's kind and a stored base, and
 * `anbase upgrade` merges template changes into the project.
 */
export const OWNERSHIP_MODES = ["create-once", "managed"] as const;
export type OwnershipMode = (typeof OWNERSHIP_MODES)[number];
export const OWNERSHIP_MODE = {
  createOnce: "create-once",
  managed: "managed",
} as const satisfies Record<string, OwnershipMode>;

export const OWNERSHIP_DEFAULTS = {
  /** A manifest with no `ownership` field was written before the field existed. */
  recorded: OWNERSHIP_MODE.managed,
  /** What `anbase init` records for a new project. */
  created: OWNERSHIP_MODE.createOnce,
} as const satisfies Record<string, OwnershipMode>;

export interface ManifestShape {
  /** The manifest version written; an older CLI refuses a higher one. */
  version: number;
  /** Whether the manifest keeps a per-file record. */
  files: boolean;
}

/** `managed` stays at version 2 so a pinned-back older CLI still reads it. */
export const MANIFEST_SHAPES: Readonly<Record<OwnershipMode, ManifestShape>> = {
  [OWNERSHIP_MODE.managed]: { version: 2, files: true },
  [OWNERSHIP_MODE.createOnce]: { version: 3, files: false },
};

export function isOwnershipMode(value: unknown): value is OwnershipMode {
  return OWNERSHIP_MODES.some((mode) => mode === value);
}

export function ownershipOf(manifest: {
  ownership?: OwnershipMode;
}): OwnershipMode {
  return manifest.ownership ?? OWNERSHIP_DEFAULTS.recorded;
}
