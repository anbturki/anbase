import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DEPENDENCY_FIELDS, exists, isPackageName } from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "../../constants";
import { type Dependent, RESOLUTION_STATUS } from "../port";

const NODE_MODULES = "node_modules";
const PROJECT_ROOT = ".";
const PARENT_DIR = "..";
/** Installed packages' devDependencies are never installed, so only a workspace's count. */
const INSTALLED_FIELDS = DEPENDENCY_FIELDS.filter(
  (field) => field !== "devDependencies",
);

function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(`${dir}${sep}`);
}

/** Node's lookup: the nearest `node_modules/<name>` from `from` upwards, as a real path. */
async function packageDir(from: string, name: string): Promise<string | null> {
  let dir = from;
  while (true) {
    const candidate = join(dir, NODE_MODULES, name);
    if (await exists(join(candidate, PACKAGE_MANIFEST)))
      return realpath(candidate);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Node's lookup from `workspace` up to the project root and no further, as
 * the linked path relative to `cwd`; `undefined` when nothing is installed.
 */
export async function resolveInProject(
  cwd: string,
  workspace: string,
  name: string,
): Promise<string | undefined> {
  if (!isPackageName(name)) return undefined;
  let dir = relative(cwd, resolve(cwd, workspace)) || PROJECT_ROOT;
  if (isAbsolute(dir) || dir.split(sep)[0] === PARENT_DIR) return undefined;
  while (true) {
    const candidate = join(dir, NODE_MODULES, name);
    if (await exists(join(cwd, candidate, PACKAGE_MANIFEST))) return candidate;
    if (dir === PROJECT_ROOT) return undefined;
    dir = dirname(dir);
  }
}

async function declaredNames(
  dir: string,
  fields: readonly string[],
): Promise<string[]> {
  const pkg: unknown = JSON.parse(
    await Bun.file(join(dir, PACKAGE_MANIFEST)).text(),
  );
  if (typeof pkg !== "object" || pkg === null) return [];
  const groups: Record<string, unknown> = { ...pkg };
  return fields.flatMap((field) => {
    const group = groups[field];
    return typeof group === "object" && group !== null
      ? Object.keys(group)
      : [];
  });
}

interface Walk {
  root: string;
  copy: string;
  name: string;
  seen: Set<string>;
  dependents: Dependent[];
}

function classify(walk: Walk, from: string, target: string | null): Dependent {
  const dir = relative(walk.root, from);
  if (target === null) return { dir, status: RESOLUTION_STATUS.missing };
  if (isInside(target, walk.copy))
    return { dir, status: RESOLUTION_STATUS.linked };
  return {
    dir,
    status: RESOLUTION_STATUS.split,
    resolved: relative(walk.root, target),
  };
}

async function visit(
  walk: Walk,
  dir: string,
  fields: readonly string[],
): Promise<string[]> {
  const next: string[] = [];
  for (const dep of await declaredNames(dir, fields)) {
    const target = await packageDir(dir, dep);
    if (dep === walk.name) walk.dependents.push(classify(walk, dir, target));
    if (target !== null && !walk.seen.has(target)) {
      walk.seen.add(target);
      next.push(target);
    }
  }
  return next;
}

/**
 * Walks the installed graph from every workspace and resolves `name` the way
 * Node does from each package that declares it. Bun links a workspace member
 * only when the declared range accepts its version and says nothing when it
 * does not, so this is the one check that the copy is the only copy. Store
 * entries an earlier install left behind are not reached, so not reported.
 */
export async function dependentsOf(
  cwd: string,
  workspaces: readonly string[],
  name: string,
  ejectedDir: string,
): Promise<Dependent[]> {
  const root = await realpath(cwd);
  const walk: Walk = {
    root,
    copy: await realpath(join(cwd, ejectedDir)),
    name,
    seen: new Set(),
    dependents: [],
  };
  let queue: string[] = [];
  for (const workspace of workspaces) {
    const dir = await realpath(join(cwd, workspace));
    walk.seen.add(dir);
    queue.push(...(await visit(walk, dir, DEPENDENCY_FIELDS)));
  }
  while (queue.length) {
    const level = queue;
    queue = [];
    for (const dir of level)
      queue.push(...(await visit(walk, dir, INSTALLED_FIELDS)));
  }
  return walk.dependents.sort((a, b) => a.dir.localeCompare(b.dir));
}
