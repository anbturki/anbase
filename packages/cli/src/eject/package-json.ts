import {
  DEPENDENCY_FIELDS,
  EJECT_EXPORTS_MODE,
  type EjectExportsMode,
  type PackageJson,
} from "@anbase/scaffold";
import { SOURCE_WORKSPACE_PROTOCOL as WORKSPACE_PROTOCOL } from "./constants";
import { EjectError } from "./errors";

const BUILD_SCRIPT = "build";
const DIST_ENTRY = /^\.\/dist\/(.+?)(?:\.d\.ts|\.js)$/;
const SOURCE_EXTENSIONS = [".ts", ".tsx"] as const;
/** Fields `source` mode points at the TypeScript entry. */
const ENTRY_FIELDS = ["main", "types", "exports"] as const;

type Json = PackageJson;

function isJsonObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(label: string, text: string): Json {
  const value: unknown = JSON.parse(text);
  if (!isJsonObject(value)) {
    throw new EjectError(`${label} is not a JSON object.`);
  }
  return value;
}

export interface EjectManifestInput {
  /** The package.json at the release commit, as text. */
  baseText: string;
  /** The package.json the project installed from the registry, `workspace:` ranges resolved. */
  installed: Json;
  mode: EjectExportsMode;
  /** The package's files, relative to its directory. */
  files: readonly string[];
}

function sourceEntry(target: string, files: ReadonlySet<string>): string {
  const match = DIST_ENTRY.exec(target);
  if (!match) return target;
  for (const extension of SOURCE_EXTENSIONS) {
    const candidate = `src/${match[1]}${extension}`;
    if (files.has(candidate)) return `./${candidate}`;
  }
  throw new EjectError(
    `No source file for the entry ${target}; eject it with --exports ${EJECT_EXPORTS_MODE.dist} and build it in the project.`,
  );
}

function toSource(value: unknown, files: ReadonlySet<string>): unknown {
  if (typeof value === "string") return sourceEntry(value, files);
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => toSource(item, files));
  const mapped: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    mapped[key] = toSource(item, files);
  }
  return mapped;
}

function resolveWorkspaceRanges(pkg: Json, installed: Json): void {
  for (const field of DEPENDENCY_FIELDS) {
    const group = pkg[field];
    if (!group) continue;
    for (const [name, spec] of Object.entries(group)) {
      if (!spec.startsWith(WORKSPACE_PROTOCOL)) continue;
      const published = installed[field]?.[name];
      if (published === undefined) {
        throw new EjectError(
          `The installed package does not record ${field}.${name}; reinstall it (bun install) and retry.`,
        );
      }
      group[name] = published;
    }
  }
}

function ejected(input: EjectManifestInput): Json {
  const pkg = parseJson("The base package.json", input.baseText);
  resolveWorkspaceRanges(pkg, input.installed);
  if (input.mode === EJECT_EXPORTS_MODE.dist) return pkg;
  const files = new Set(input.files);
  for (const field of ENTRY_FIELDS) {
    if (pkg[field] !== undefined) pkg[field] = toSource(pkg[field], files);
  }
  if (pkg.scripts) delete pkg.scripts[BUILD_SCRIPT];
  return pkg;
}

/** Changes to a package.json as `bun pm pkg` key paths: values to set, keys to delete. */
export interface PackageEdits {
  set: Record<string, unknown>;
  remove: string[];
}

/** Every key path eject may change: the entries, the build script and each `workspace:` range. */
function editablePaths(base: Json): string[][] {
  const paths: string[][] = ENTRY_FIELDS.map((field) => [field]);
  paths.push(["scripts", BUILD_SCRIPT]);
  for (const field of DEPENDENCY_FIELDS) {
    for (const [name, spec] of Object.entries(base[field] ?? {})) {
      if (spec.startsWith(WORKSPACE_PROTOCOL)) paths.push([field, name]);
    }
  }
  return paths;
}

function valueAt(pkg: Json, path: readonly string[]): unknown {
  let value: unknown = pkg;
  for (const key of path) {
    if (!isJsonObject(value)) return undefined;
    value = value[key];
  }
  return value;
}

/** A dot-joined key for `bun pm pkg`; a segment holding a dot would split, so it is refused. */
function keyPath(path: readonly string[]): string {
  if (path.some((segment) => segment.includes("."))) {
    throw new EjectError(`Cannot edit package.json key ${path.join(" > ")}.`);
  }
  return path.join(".");
}

function editsBetween(from: Json, to: Json, base: Json): PackageEdits {
  const edits: PackageEdits = { set: {}, remove: [] };
  for (const path of editablePaths(base)) {
    const next = valueAt(to, path);
    if (Bun.deepEquals(valueAt(from, path), next)) continue;
    if (next === undefined) edits.remove.push(keyPath(path));
    else edits.set[keyPath(path)] = next;
  }
  return edits;
}

/** The edits that turn the released package.json into the ejected copy's: published ranges, entries per `mode`. */
export function ejectEdits(input: EjectManifestInput): PackageEdits {
  const base = parseJson("The base package.json", input.baseText);
  return editsBetween(base, ejected(input), base);
}

function restoreField(
  local: Json,
  base: Json,
  wrote: Json,
  field: string,
): void {
  if (!Bun.deepEquals(local[field], wrote[field])) return;
  if (base[field] === undefined) delete local[field];
  else local[field] = base[field];
}

function restoreRanges(local: Json, base: Json): void {
  for (const field of DEPENDENCY_FIELDS) {
    const baseGroup = base[field] ?? {};
    const localGroup = local[field];
    if (!localGroup) continue;
    for (const [name, spec] of Object.entries(baseGroup)) {
      const isWorkspace = spec.startsWith(WORKSPACE_PROTOCOL);
      if (isWorkspace && localGroup[name] !== undefined)
        localGroup[name] = spec;
    }
  }
}

function restoreBuildScript(local: Json, base: Json, wrote: Json): void {
  const baseBuild = base.scripts?.[BUILD_SCRIPT];
  const removedByEject = wrote.scripts?.[BUILD_SCRIPT] === undefined;
  const stillRemoved = local.scripts?.[BUILD_SCRIPT] === undefined;
  if (baseBuild === undefined || !removedByEject || !stillRemoved) return;
  local.scripts = { ...local.scripts, [BUILD_SCRIPT]: baseBuild };
}

/**
 * The edits that put back every change eject made, so the upstream patch
 * carries only the project's own. `restoresBase` is true when the result is
 * the released package.json, field for field.
 */
export function restoreEdits(
  localText: string,
  input: Omit<EjectManifestInput, "installed">,
): PackageEdits & { restoresBase: boolean } {
  const base = parseJson("The base package.json", input.baseText);
  const local = parseJson("The ejected package.json", localText);
  const restored = parseJson("The ejected package.json", localText);
  const wrote = ejectedWithoutRanges(input);
  for (const field of ENTRY_FIELDS) restoreField(restored, base, wrote, field);
  restoreBuildScript(restored, base, wrote);
  restoreRanges(restored, base);
  const edits = editsBetween(local, restored, base);
  return { ...edits, restoresBase: Bun.deepEquals(restored, base) };
}

/** What eject wrote, apart from the resolved ranges (which `restoreRanges` handles by protocol). */
function ejectedWithoutRanges(
  input: Omit<EjectManifestInput, "installed">,
): Json {
  const base = parseJson("The base package.json", input.baseText);
  return ejected({ ...input, installed: workspaceIdentity(base) });
}

/** An "installed" manifest whose ranges are the base's own, so resolving changes nothing. */
function workspaceIdentity(base: Json): Json {
  const identity: Json = {};
  for (const field of DEPENDENCY_FIELDS) identity[field] = base[field];
  return identity;
}
