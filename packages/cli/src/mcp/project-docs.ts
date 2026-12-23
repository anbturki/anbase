import { realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  DEPENDENCY_FIELDS,
  exists,
  isPackageName,
  type PackageJson,
  readPkg,
} from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "../eject/constants";
import { defaultRunner } from "../eject/run";
import {
  createWorkspaceManager,
  type WorkspaceManagerPort,
} from "../eject/workspace-manager";
import type { ProjectResourceOptions } from "./docs-options";
import {
  PACKAGE_DOCS_LAYOUT,
  type PackageDocsLayout,
} from "./package-docs-layout";
import { insideRoots } from "./roots";

const ROOT_WORKSPACES = ["."];
const SCOPE_SEPARATOR = "/";

/** One install of a package some workspace declares. */
export interface ProjectPackageDocs {
  name: string;
  /** Absent when no workspace that declares it has it installed. */
  version?: string;
  /** The installed version's own one-line summary, from its package.json. */
  description?: string;
  /** The `llms.txt` index of the installed version's docs, relative to the project; absent when it ships none. */
  docs?: string;
  /** Workspaces (`.` for the root) that declare it and resolve this install. */
  workspaces: string[];
}

export type ProjectDocsOptions = Pick<
  ProjectResourceOptions,
  "docsScopes" | "docsByScope" | "workspaceManager"
>;

interface Install {
  dir: string;
  // Links followed: an isolated install links several workspaces to one store entry.
  real: string;
  version: string;
  description?: string;
}

function scopeOf(name: string): string {
  return name.slice(0, name.indexOf(SCOPE_SEPARATOR));
}

function inScope(name: string, scopes: readonly string[]): boolean {
  const scoped = scopes.some((scope) => name.startsWith(`${scope}/`));
  return scoped && isPackageName(name);
}

function layoutOf(
  name: string,
  options: ProjectDocsOptions,
): PackageDocsLayout {
  return options.docsByScope[scopeOf(name)]?.layout ?? PACKAGE_DOCS_LAYOUT;
}

function insideProject(projectDir: string, path: string): boolean {
  return insideRoots(path, projectDir, [projectDir]) !== undefined;
}

// Missing, unparseable or non-object manifests read as absent: one broken file never fails the listing.
async function manifestAt(path: string): Promise<PackageJson | undefined> {
  if (!(await exists(path))) return undefined;
  const pkg = await readPkg(path).catch(() => undefined);
  const isObject = typeof pkg === "object" && pkg !== null;
  return isObject ? pkg : undefined;
}

async function declaredIn(
  projectDir: string,
  workspace: string,
  scopes: readonly string[],
): Promise<string[]> {
  const manifest = join(workspace, PACKAGE_MANIFEST);
  if (!insideProject(projectDir, manifest)) return [];
  const pkg = await manifestAt(join(projectDir, manifest));
  if (pkg === undefined) return [];
  const names = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(pkg[field] ?? {}),
  );
  return [...new Set(names)].filter((name) => inScope(name, scopes));
}

// An install linked out of the project (`bun link`) reads as absent, like a workspace that leads out.
async function installOf(
  projectDir: string,
  manager: WorkspaceManagerPort,
  workspace: string,
  name: string,
): Promise<Install | undefined> {
  const dir = await manager.resolve(name, workspace);
  if (dir === undefined || !insideProject(projectDir, dir)) return undefined;
  const pkg = await manifestAt(join(projectDir, dir, PACKAGE_MANIFEST));
  const version = pkg?.name === name ? pkg.version : undefined;
  if (typeof version !== "string") return undefined;
  const real = await realpath(join(projectDir, dir));
  const description =
    typeof pkg?.description === "string" ? pkg.description : undefined;
  return { dir, real, version, description };
}

async function docsOf(
  projectDir: string,
  install: Install | undefined,
  layout: PackageDocsLayout,
): Promise<string | undefined> {
  if (install === undefined) return undefined;
  const index = join(install.dir, layout.dir, layout.index);
  if (!insideProject(projectDir, index)) return undefined;
  return (await exists(join(projectDir, index))) ? index : undefined;
}

async function workspacesOf(
  projectDir: string,
  manager: WorkspaceManagerPort,
): Promise<string[]> {
  const root = await manifestAt(join(projectDir, PACKAGE_MANIFEST));
  if (root === undefined) return [];
  const workspaces = await manager.workspaces().catch(() => ROOT_WORKSPACES);
  return workspaces.filter((workspace) => insideProject(projectDir, workspace));
}

/**
 * Every package in `docsScopes` a workspace of the project declares, once per
 * install it resolves to, with the docs that install ships. Reads only the
 * project's manifests and installed packages, through the workspace manager;
 * imports nothing.
 */
export async function projectPackageDocs(
  projectDir: string,
  options: ProjectDocsOptions,
): Promise<ProjectPackageDocs[]> {
  const manager = createWorkspaceManager(
    options.workspaceManager,
    projectDir,
    defaultRunner,
  );
  const byInstall = new Map<string, ProjectPackageDocs>();
  for (const workspace of await workspacesOf(projectDir, manager)) {
    const names = await declaredIn(projectDir, workspace, options.docsScopes);
    for (const name of names) {
      const install = await installOf(projectDir, manager, workspace, name);
      const key = `${name}\0${install?.real ?? ""}`;
      const seen = byInstall.get(key);
      if (seen !== undefined) {
        seen.workspaces.push(workspace);
        continue;
      }
      byInstall.set(key, {
        name,
        version: install?.version,
        description: install?.description,
        docs: await docsOf(projectDir, install, layoutOf(name, options)),
        workspaces: [workspace],
      });
    }
  }
  return [...byInstall.values()].sort((a, b) => a.name.localeCompare(b.name));
}
