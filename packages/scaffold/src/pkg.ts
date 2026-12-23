import { exists, read, write } from "./files";

export interface PackageJson {
  name?: string;
  version?: string;
  private?: boolean;
  type?: "module" | "commonjs";
  workspaces?: string[];
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  bin?: string | Record<string, string>;
  exports?: unknown;
  files?: string[];
  publishConfig?: Record<string, unknown>;
  [key: string]: unknown;
}

const PACKAGE_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/** An npm package name, scoped or not (lowercase, URL-safe characters). */
export function isPackageName(name: string): boolean {
  return PACKAGE_NAME.test(name);
}

const KEY_ORDER = [
  "name",
  "version",
  "description",
  "private",
  "type",
  "packageManager",
  "license",
  "author",
  "repository",
  "homepage",
  "bugs",
  "keywords",
  "main",
  "module",
  "types",
  "bin",
  "exports",
  "files",
  "publishConfig",
  "workspaces",
  "scripts",
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

function sortKeys(pkg: PackageJson): PackageJson {
  const source: Record<string, unknown> = pkg;
  const sorted: Record<string, unknown> = {};
  for (const key of KEY_ORDER) {
    if (Object.hasOwn(source, key)) {
      sorted[key] = source[key];
    }
  }
  for (const key of Object.keys(source).sort()) {
    if (!Object.hasOwn(sorted, key)) {
      sorted[key] = source[key];
    }
  }
  return sorted;
}

function sortRecord(
  record: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!record) return undefined;
  const keys = Object.keys(record);
  if (keys.length === 0) return undefined;
  const sorted: Record<string, string> = {};
  for (const key of keys.sort()) {
    const value = record[key];
    if (value !== undefined) sorted[key] = value;
  }
  return sorted;
}

export async function readPkg(path: string): Promise<PackageJson> {
  if (!(await exists(path))) {
    throw new Error(`No package.json at ${path}`);
  }
  return JSON.parse(await read(path)) as PackageJson;
}

async function readOrInitPkg(path: string): Promise<PackageJson> {
  if (await exists(path)) {
    return JSON.parse(await read(path)) as PackageJson;
  }
  return {};
}

/** package.json text in the key order and record sorting every module writes. */
export function serializePkg(pkg: PackageJson): string {
  const normalized: PackageJson = { ...pkg };
  for (const key of [
    "scripts",
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ] as const) {
    const sorted = sortRecord(normalized[key]);
    if (sorted) normalized[key] = sorted;
    else delete normalized[key];
  }
  return `${JSON.stringify(sortKeys(normalized), null, 2)}\n`;
}

export async function writePkg(path: string, pkg: PackageJson): Promise<void> {
  await write(path, serializePkg(pkg), { overwrite: true });
}

export interface PatchPkgOptions {
  create?: boolean;
}

export async function patchPkg(
  path: string,
  fn: (pkg: PackageJson) => void | Promise<void>,
  opts: PatchPkgOptions = {},
): Promise<void> {
  const pkg = opts.create ? await readOrInitPkg(path) : await readPkg(path);
  await fn(pkg);
  await writePkg(path, pkg);
}

export async function addScript(
  path: string,
  name: string,
  cmd: string,
  opts: PatchPkgOptions = {},
): Promise<void> {
  await patchPkg(
    path,
    (pkg) => {
      pkg.scripts ??= {};
      pkg.scripts[name] = cmd;
    },
    opts,
  );
}

export async function addScripts(
  path: string,
  scripts: Record<string, string>,
  opts: PatchPkgOptions = {},
): Promise<void> {
  await patchPkg(
    path,
    (pkg) => {
      pkg.scripts ??= {};
      Object.assign(pkg.scripts, scripts);
    },
    opts,
  );
}

export async function addDep(
  path: string,
  name: string,
  version: string,
  opts: PatchPkgOptions = {},
): Promise<void> {
  await patchPkg(
    path,
    (pkg) => {
      pkg.dependencies ??= {};
      pkg.dependencies[name] = version;
    },
    opts,
  );
}

export async function addDevDep(
  path: string,
  name: string,
  version: string,
  opts: PatchPkgOptions = {},
): Promise<void> {
  await patchPkg(
    path,
    (pkg) => {
      pkg.devDependencies ??= {};
      pkg.devDependencies[name] = version;
    },
    opts,
  );
}
