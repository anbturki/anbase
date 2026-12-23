import { join } from "node:path";
import { type EjectedEntry, parseEjectedEntry } from "./ejected";
import { exists, isProjectPath, normalizePath, read, write } from "./files";
import {
  isOwnershipMode,
  MANIFEST_SHAPES,
  OWNERSHIP_MODES,
  type OwnershipMode,
  ownershipOf,
} from "./ownership/modes";
import { isPackageName } from "./pkg";
import {
  parseResourceEntry,
  RESOURCE_RECORD_NAME,
  type ResourceEntry,
} from "./resources";

/**
 * A manifest recording ejected packages is written at least at this version,
 * so a CLI that predates `ejected` refuses it (ManifestVersionError) instead
 * of dropping the field on its next write.
 */
export const EJECTED_MANIFEST_VERSION = 3;

/** Like `ejected`: a manifest recording generated resources is written at least at this version. */
export const RESOURCES_MANIFEST_VERSION = 4;

/** The highest manifest version this CLI reads: the newest it can write, for any shape or with packages ejected. */
export const MANIFEST_VERSION = Math.max(
  EJECTED_MANIFEST_VERSION,
  RESOURCES_MANIFEST_VERSION,
  ...Object.values(MANIFEST_SHAPES).map((shape) => shape.version),
);
export const MANIFEST_PATH = ".anbase/manifest.json";

/**
 * `owned` files are written whole by modules, so a fresh render reproduces
 * them and `anbase upgrade` can three-way merge them. `patched` files carry
 * content a render cannot replay (an upstream generator, `bun add`, the
 * user) with module edits layered on top. `seeded` files are written once
 * and belong to the project from then on: never re-rendered over, merged or
 * deleted without asking.
 */
export const FILE_KINDS = ["owned", "patched", "seeded"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
export const FILE_KIND = {
  owned: "owned",
  patched: "patched",
  seeded: "seeded",
} as const satisfies Record<FileKind, FileKind>;

/** A higher rank wins when two touches record different kinds for one path. */
const KIND_RANK: Readonly<Record<FileKind, number>> = {
  owned: 0,
  patched: 1,
  seeded: 2,
};

export function strictestKind(a: FileKind, b: FileKind | undefined): FileKind {
  if (b === undefined) return a;
  return KIND_RANK[b] > KIND_RANK[a] ? b : a;
}

export interface FileEntry {
  module: string;
  kind: FileKind;
  /** A seeded file the project already had when a module seeded its path; anbase never deletes it. */
  adopted?: boolean;
}

export interface ModuleEntry {
  version: string;
  appliedAt: string;
  answers?: Record<string, unknown>;
}

export interface Manifest {
  version: number;
  cliVersion?: string;
  scope: string;
  appName: string;
  preset: string;
  createdAt: string;
  /** Unset on a manifest written before the field existed: `managed`. */
  ownership?: OwnershipMode;
  modules: Record<string, ModuleEntry>;
  /** Always `{}` in a `create-once` project. */
  files: Record<string, FileEntry>;
  /**
   * Packages the project keeps at its own range: never bumped, and a module's
   * `bun add` of one a workspace already declares is skipped. Any valid npm
   * name is accepted here; which scopes may be pinned is the caller's rule.
   */
  pinned?: string[];
  /**
   * Packages copied into the project with `anbase eject`, by package name.
   * Optional, so manifests without it (and CLIs that predate it) read as before.
   */
  ejected?: Record<string, EjectedEntry>;
  /**
   * What `anbase generate resource` wrote, by resource name. Optional, so
   * manifests without it (and CLIs that predate it) read as before.
   */
  resources?: Record<string, ResourceEntry>;
}

export class ManifestVersionError extends Error {
  constructor(
    readonly path: string,
    readonly found: unknown,
  ) {
    super(
      `Manifest at ${path} declares version ${String(found)}, but this anbase CLI supports up to ${MANIFEST_VERSION}. Upgrade the anbase CLI to continue.`,
    );
    this.name = "ManifestVersionError";
  }
}

export class ManifestShapeError extends Error {
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`Manifest at ${path} is malformed: ${reason}`);
    this.name = "ManifestShapeError";
  }
}

export function manifestFile(cwd: string): string {
  return join(cwd, MANIFEST_PATH);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFileKind(value: unknown): value is FileKind {
  return FILE_KINDS.some((kind) => kind === value);
}

function parseModules(
  path: string,
  raw: Record<string, unknown>,
): Record<string, ModuleEntry> {
  const modules: Record<string, ModuleEntry> = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (
      !isRecord(entry) ||
      typeof entry.version !== "string" ||
      typeof entry.appliedAt !== "string"
    ) {
      throw new ManifestShapeError(path, `module "${id}" is malformed`);
    }
    const parsed: ModuleEntry = {
      version: entry.version,
      appliedAt: entry.appliedAt,
    };
    if (isRecord(entry.answers)) parsed.answers = entry.answers;
    modules[id] = parsed;
  }
  return modules;
}

function parsePinned(path: string, raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  const valid =
    Array.isArray(raw) &&
    raw.every((name) => typeof name === "string" && isPackageName(name));
  if (!valid) {
    throw new ManifestShapeError(
      path,
      "`pinned` must be a list of package names",
    );
  }
  return raw;
}

function parseEjected(
  path: string,
  raw: unknown,
): Record<string, EjectedEntry> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new ManifestShapeError(path, "`ejected` must be an object");
  }
  const ejected: Record<string, EjectedEntry> = {};
  for (const [name, value] of Object.entries(raw)) {
    const entry = parseEjectedEntry(value);
    const valid =
      entry !== null &&
      isPackageName(name) &&
      isProjectPath(entry.dir) &&
      normalizePath(entry.dir) !== ".";
    if (!valid) {
      throw new ManifestShapeError(path, `ejected "${name}" is malformed`);
    }
    ejected[name] = entry;
  }
  return ejected;
}

function parseResources(
  path: string,
  raw: unknown,
): Record<string, ResourceEntry> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new ManifestShapeError(path, "`resources` must be an object");
  }
  const resources: Record<string, ResourceEntry> = {};
  for (const [name, value] of Object.entries(raw)) {
    const entry = parseResourceEntry(value);
    if (entry === null || !RESOURCE_RECORD_NAME.test(name)) {
      throw new ManifestShapeError(path, `resource "${name}" is malformed`);
    }
    resources[name] = entry;
  }
  return resources;
}

function parseFiles(path: string, raw: unknown): Record<string, FileEntry> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    throw new ManifestShapeError(path, "`files` must be an object");
  }
  const files: Record<string, FileEntry> = {};
  for (const [file, entry] of Object.entries(raw)) {
    if (
      !isRecord(entry) ||
      typeof entry.module !== "string" ||
      !isFileKind(entry.kind)
    ) {
      throw new ManifestShapeError(path, `file "${file}" is malformed`);
    }
    if (!isProjectPath(file)) {
      throw new ManifestShapeError(
        path,
        `file "${file}" is not a path inside the project`,
      );
    }
    const parsed: FileEntry = { module: entry.module, kind: entry.kind };
    if (entry.adopted === true) parsed.adopted = true;
    files[file] = parsed;
  }
  return files;
}

function parseOwnership(path: string, raw: unknown): OwnershipMode | undefined {
  if (raw === undefined) return undefined;
  if (isOwnershipMode(raw)) return raw;
  throw new ManifestShapeError(
    path,
    `\`ownership\` must be one of ${OWNERSHIP_MODES.join(", ")}`,
  );
}

/** A version 1 manifest carries no file list, so it reads as v2 with `files: {}`. */
function parseManifest(path: string, raw: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new ManifestShapeError(path, `invalid JSON (${reason})`);
  }
  if (!isRecord(parsed)) {
    throw new ManifestShapeError(path, "expected an object");
  }
  if (typeof parsed.version !== "number") {
    throw new ManifestShapeError(path, "missing numeric `version`");
  }
  if (parsed.version > MANIFEST_VERSION) {
    throw new ManifestVersionError(path, parsed.version);
  }
  const { scope, appName, preset, createdAt, modules, cliVersion, ownership } =
    parsed;
  if (
    typeof scope !== "string" ||
    typeof appName !== "string" ||
    typeof preset !== "string" ||
    typeof createdAt !== "string" ||
    !isRecord(modules)
  ) {
    throw new ManifestShapeError(path, "missing required fields");
  }
  const mode = parseOwnership(path, ownership);
  return {
    version: MANIFEST_SHAPES[ownershipOf({ ownership: mode })].version,
    cliVersion: typeof cliVersion === "string" ? cliVersion : undefined,
    scope,
    appName,
    preset,
    createdAt,
    ownership: mode,
    modules: parseModules(path, modules),
    files: parseFiles(path, parsed.files),
    pinned: parsePinned(path, parsed.pinned),
    ejected: parseEjected(path, parsed.ejected),
    resources: parseResources(path, parsed.resources),
  };
}

export async function readManifest(cwd: string): Promise<Manifest | null> {
  const path = manifestFile(cwd);
  if (!(await exists(path))) return null;
  return parseManifest(path, await read(path));
}

export async function writeManifest(
  cwd: string,
  manifest: Manifest,
): Promise<void> {
  await write(
    manifestFile(cwd),
    `${JSON.stringify(serialized(manifest), null, 2)}\n`,
    { overwrite: true },
  );
}

/** The manifest as its ownership mode writes it: a `create-once` one has no `files`. */
function serialized(manifest: Manifest): Record<string, unknown> {
  const shape = MANIFEST_SHAPES[ownershipOf(manifest)];
  const current: Record<string, unknown> = {
    ...manifest,
    version: writtenVersion(manifest),
  };
  if (!shape.files) delete current.files;
  return current;
}

function writtenVersion(manifest: Manifest): number {
  const shapeVersion = MANIFEST_SHAPES[ownershipOf(manifest)].version;
  let version = shapeVersion;
  if (Object.keys(manifest.ejected ?? {}).length) {
    version = Math.max(version, EJECTED_MANIFEST_VERSION);
  }
  if (Object.keys(manifest.resources ?? {}).length) {
    version = Math.max(version, RESOURCES_MANIFEST_VERSION);
  }
  return version;
}

export function newManifest(opts: {
  scope: string;
  appName: string;
  preset: string;
  cliVersion?: string;
  /** Unset: a `managed` manifest, as every manifest was before the field. */
  ownership?: OwnershipMode;
}): Manifest {
  return {
    version: MANIFEST_SHAPES[ownershipOf(opts)].version,
    cliVersion: opts.cliVersion,
    scope: opts.scope,
    appName: opts.appName,
    preset: opts.preset,
    createdAt: new Date().toISOString(),
    ownership: opts.ownership,
    modules: {},
    files: {},
  };
}

/**
 * Records the answers a module was applied with, even when empty: `{}` means
 * "applied with every default", while a missing `answers` marks a manifest
 * written before answers were recorded.
 */
export function recordModule(
  manifest: Manifest,
  id: string,
  version: string,
  answers?: Record<string, unknown>,
): void {
  manifest.modules[id] = {
    version,
    appliedAt: new Date().toISOString(),
    answers,
  };
}

/**
 * Drop a module from the manifest. No-op if the id isn't recorded - revert
 * flows can call this unconditionally.
 */
export function forgetModule(manifest: Manifest, id: string): void {
  delete manifest.modules[id];
}

/**
 * Kinds only move towards the project: once foreign content is mixed in a
 * file never reads as `owned` again, and a `seeded` file stays the project's.
 */
export function recordFile(
  manifest: Manifest,
  path: string,
  module: string,
  kind: FileKind,
): void {
  const existing = manifest.files[path];
  if (!existing) {
    manifest.files[path] = { module, kind };
    return;
  }
  existing.kind = strictestKind(existing.kind, kind);
}

/** Marks a seeded path as one the project already had, so anbase never deletes it. */
export function markAdopted(manifest: Manifest, path: string): void {
  const entry = manifest.files[path];
  if (entry) entry.adopted = true;
}

export function isAdopted(manifest: Manifest, path: string): boolean {
  return manifest.files[path]?.adopted === true;
}

export function filesOfKind(manifest: Manifest, kind: FileKind): string[] {
  return Object.entries(manifest.files)
    .filter(([, entry]) => entry.kind === kind)
    .map(([path]) => path)
    .sort();
}

export function seededFilesOf(manifest: Manifest, moduleId: string): string[] {
  return filesOfKind(manifest, FILE_KIND.seeded).filter(
    (path) => manifest.files[path]?.module === moduleId,
  );
}

export function forgetFile(manifest: Manifest, path: string): void {
  delete manifest.files[path];
}

export function forgetFilesUnder(manifest: Manifest, dir: string): string[] {
  const prefix = `${dir}/`;
  const forgotten = Object.keys(manifest.files).filter(
    (path) => path === dir || path.startsWith(prefix),
  );
  for (const path of forgotten) forgetFile(manifest, path);
  return forgotten;
}
