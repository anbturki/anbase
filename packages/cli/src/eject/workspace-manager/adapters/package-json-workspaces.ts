import { join } from "node:path";
import {
  DEPENDENCY_FIELDS,
  exists,
  type PackageJson,
  readPkg,
} from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "../../constants";
import type { Declaration } from "../port";

/** Root `workspaces` patterns, in either the array or the `{ packages }` form. */
export function workspacePatterns(root: PackageJson): string[] {
  const raw: unknown = root.workspaces;
  if (Array.isArray(raw)) return raw.filter((p) => typeof p === "string");
  const isObject = typeof raw === "object" && raw !== null;
  const packages: unknown = isObject && "packages" in raw ? raw.packages : [];
  return Array.isArray(packages)
    ? packages.filter((p) => typeof p === "string")
    : [];
}

/** Whether a root `workspaces` pattern covers `dir`, so Bun links the package it holds. */
export function isCoveredByWorkspaces(
  patterns: readonly string[],
  dir: string,
): boolean {
  return patterns.some((pattern) => new Bun.Glob(pattern).match(dir));
}

/** Every workspace directory, `.` (the root) first. */
export async function listWorkspaces(cwd: string): Promise<string[]> {
  const root = await readPkg(join(cwd, PACKAGE_MANIFEST));
  const dirs = new Set<string>();
  for (const pattern of workspacePatterns(root)) {
    const glob = new Bun.Glob(`${pattern}/${PACKAGE_MANIFEST}`);
    for await (const path of glob.scan({ cwd, onlyFiles: true })) {
      if (path.includes("node_modules")) continue;
      dirs.add(path.slice(0, -`/${PACKAGE_MANIFEST}`.length));
    }
  }
  return [".", ...[...dirs].sort()];
}

/** The workspaces declaring `name`, apart from `except` (the ejected copy itself). */
export async function declarationsOf(
  cwd: string,
  name: string,
  except?: string,
): Promise<Declaration[]> {
  const found: Declaration[] = [];
  for (const workspace of await listWorkspaces(cwd)) {
    if (workspace === except) continue;
    const path = join(cwd, workspace, PACKAGE_MANIFEST);
    if (!(await exists(path))) continue;
    const pkg = await readPkg(path);
    for (const field of DEPENDENCY_FIELDS) {
      const spec = pkg[field]?.[name];
      if (spec !== undefined) found.push({ workspace, field, spec });
    }
  }
  return found;
}
