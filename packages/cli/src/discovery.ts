import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  exists,
  type KeyLayout,
  type Module,
  type NewKeyPlacement,
  type PatchFileOptions,
} from "@anbase/scaffold";
import { importFresh } from "./fresh-import";
import anbaseModule from "./modules/anbase";
import auditModule from "./modules/audit";
import authModule from "./modules/auth";
import backendModule from "./modules/backend";
import backendWorkersModule from "./modules/backend-workers";
import baseModule from "./modules/base";
import biomeModule from "./modules/biome";
import cacheModule from "./modules/cache";
import clientModule from "./modules/client";
import cloudflareWorkersModule from "./modules/cloudflare-workers";
import composeModule from "./modules/compose";
import dbModule from "./modules/db";
import devMcpModule from "./modules/dev-mcp";
import edenModule from "./modules/eden";
import emailModule from "./modules/email";
import formsModule from "./modules/forms";
import githubActionsModule from "./modules/github-actions";
import i18nModule from "./modules/i18n";
import mcpModule from "./modules/mcp";
import openapiModule from "./modules/openapi";
import polarModule from "./modules/polar";
import posthogModule from "./modules/posthog";
import queryModule from "./modules/query";
import rateLimitModule from "./modules/rate-limit";
import sharedModule from "./modules/shared";
import storageModule from "./modules/storage";
import stripeModule from "./modules/stripe";
import terraformModule from "./modules/terraform";
import themeModule from "./modules/theme";
import {
  createTurborepoModule,
  TURBOREPO_MODULE_ID,
  taskEnvSources,
} from "./modules/turborepo";
import uiModule from "./modules/ui";
import {
  NO_UPGRADE_CONFIG,
  type ProjectUpgradeConfig,
  parseUpgradeConfig,
} from "./upgrade-files";

export const CONFIG_FILE = "anbase.config.ts";
export const MODULE_KEYWORD = "anbase-module";

/**
 * `modules` with `turborepo` rebuilt to declare the variables of every module
 * in the list that declares `taskEnv`, built-in or registered.
 */
export function withTaskEnvSources(modules: readonly Module[]): Module[] {
  const sources = taskEnvSources(modules);
  return modules.map((m) => {
    if (m.id !== TURBOREPO_MODULE_ID) return m;
    return createTurborepoModule(sources);
  });
}

// The turborepo entry below is a placeholder with no sources: withTaskEnvSources
// replaces it with one built from the modules around it.
const BUILT_IN_MODULES: ReadonlyArray<Module> = withTaskEnvSources([
  baseModule,
  biomeModule,
  anbaseModule,
  sharedModule,
  dbModule,
  backendModule,
  composeModule,
  clientModule,
  uiModule,
  queryModule,
  formsModule,
  themeModule,
  i18nModule,
  edenModule,
  authModule,
  cacheModule,
  storageModule,
  emailModule,
  posthogModule,
  stripeModule,
  polarModule,
  createTurborepoModule([]),
  cloudflareWorkersModule,
  backendWorkersModule,
  auditModule,
  rateLimitModule,
  mcpModule,
  openapiModule,
  devMcpModule,
  terraformModule,
  githubActionsModule,
]);

export interface AnbaseConfig {
  /**
   * Each entry is either a string (a package name to dynamic-import) or a
   * Module value (default-imported in the user's config file). String
   * entries are resolved against the user's node_modules at the cwd, so
   * they need to be installed locally first. This list is the only way a
   * third-party module's code is ever loaded.
   */
  modules: ReadonlyArray<string | Module>;
  /** How anbase reads and writes the project's files. */
  upgrade?: {
    /** Per path from the project root: `format`, `layout` and `newKeys`. */
    files?: Readonly<Record<string, PatchFileOptions>>;
    /** Every file's `layout` unless its `files` entry sets the field. */
    layout?: KeyLayout;
    /** Every file's `newKeys` unless its `files` entry sets it. */
    newKeys?: NewKeyPlacement;
  };
}

/**
 * An installed package whose `package.json` carries `MODULE_KEYWORD`. Read
 * from metadata only: listing a candidate never imports it.
 */
export interface ModuleCandidate {
  name: string;
  version: string;
  /** The root `package.json` field declaring it, or `undefined` for a transitive (hoisted) install. */
  declaredIn: DependencyField | undefined;
  /** npm install lifecycle scripts the package declares. */
  installScripts: readonly InstallScript[];
}

export const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
] as const;
export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

export const INSTALL_SCRIPTS = [
  "preinstall",
  "install",
  "postinstall",
] as const;
export type InstallScript = (typeof INSTALL_SCRIPTS)[number];

export function listBuiltInModules(): ReadonlyArray<Module> {
  return BUILT_IN_MODULES;
}

export function findBuiltInModule(id: string): Module | undefined {
  return BUILT_IN_MODULES.find((m) => m.id === id);
}

/**
 * Async, cwd-aware lookup: bundled modules, then the entries of
 * `anbase.config.ts` (bundled wins on id collision). Installed packages with
 * the `MODULE_KEYWORD` keyword are never imported here; `listModuleCandidates`
 * lists them and `anbase add <package>` registers one.
 */
export async function listModules(
  cwd?: string,
): Promise<ReadonlyArray<Module>> {
  if (!cwd) return BUILT_IN_MODULES;
  const project = await loadProjectConfig(cwd);
  return withTaskEnvSources(mergeModules(BUILT_IN_MODULES, project.modules));
}

export async function findModule(
  id: string,
  cwd?: string,
): Promise<Module | undefined> {
  const modules = await listModules(cwd);
  return modules.find((m) => m.id === id);
}

/** `anbase.config.ts`'s `upgrade.files`: how `anbase upgrade` reads each named patched file. */
export async function projectUpgradeConfig(
  cwd: string,
): Promise<ProjectUpgradeConfig> {
  return (await loadProjectConfig(cwd)).upgrade;
}

/** Package names `anbase.config.ts` registers by string entry. */
export async function listRegisteredPackages(cwd: string): Promise<string[]> {
  return (await loadProjectConfig(cwd)).packages;
}

export function modulesByIds(ids: readonly string[]): Module[] {
  const out: Module[] = [];
  for (const id of ids) {
    const mod = findBuiltInModule(id);
    if (!mod) {
      throw new Error(`Unknown module: ${id}`);
    }
    out.push(mod);
  }
  return out;
}

/** Type guard: does this value look like a `Module`? Cheapest possible check. */
function isModule(value: unknown): value is Module {
  return typeof value === "object" && value !== null && "id" in value;
}

/**
 * Resolve a package by name against `<cwd>/node_modules` and dynamic-import
 * its default export, which must be a Module. Runs the package's code: call
 * it only for a package the project registered.
 */
export async function importModulePackage(
  name: string,
  cwd: string,
): Promise<Module> {
  let resolved: string;
  try {
    resolved = Bun.resolveSync(name, cwd);
  } catch (err) {
    throw new Error(
      `Failed to resolve "${name}" from ${cwd}: ${(err as Error).message}`,
    );
  }

  let pkg: { default?: unknown };
  try {
    pkg = (await importFresh(resolved)) as { default?: unknown };
  } catch (err) {
    throw new Error(`Failed to import "${name}": ${(err as Error).message}`);
  }

  if (!isModule(pkg.default)) {
    throw new Error(
      `Package "${name}" must default-export a Module (object with an \`id\` field).`,
    );
  }
  return pkg.default;
}

interface ProjectConfig {
  modules: Module[];
  packages: string[];
  upgrade: ProjectUpgradeConfig;
}

async function loadProjectConfig(cwd: string): Promise<ProjectConfig> {
  const configPath = resolve(cwd, CONFIG_FILE);
  if (!(await exists(configPath))) {
    return { modules: [], packages: [], upgrade: NO_UPGRADE_CONFIG };
  }

  // Bun imports .ts natively and the CLI always runs under Bun.
  let mod: { default?: AnbaseConfig };
  try {
    mod = (await importFresh(configPath)) as { default?: AnbaseConfig };
  } catch (err) {
    throw new Error(`Failed to load ${configPath}: ${(err as Error).message}`);
  }

  const config = mod.default;
  if (!config || !Array.isArray(config.modules)) {
    throw new Error(
      `${configPath} must default-export an object with a \`modules\` array (got ${typeof config}).`,
    );
  }

  const out: ProjectConfig = {
    modules: [],
    packages: [],
    upgrade: parseUpgradeConfig(`${CONFIG_FILE}: upgrade`, config.upgrade),
  };
  for (const entry of config.modules) {
    if (typeof entry === "string") {
      out.modules.push(await importModulePackage(entry, cwd));
      out.packages.push(entry);
    } else if (isModule(entry)) {
      out.modules.push(entry);
    } else {
      throw new Error(
        `${CONFIG_FILE}: every \`modules\` entry must be a package name (string) or a Module object; got ${typeof entry}.`,
      );
    }
  }
  return out;
}

/**
 * Walk top-level `<cwd>/node_modules` (and one level into `@scope/...`) and
 * return every package whose `package.json` declares `MODULE_KEYWORD`,
 * sorted by name. Reads metadata only; nothing is imported. Unreadable
 * entries are skipped.
 */
export async function listModuleCandidates(
  cwd: string,
): Promise<ModuleCandidate[]> {
  const root = join(cwd, "node_modules");
  if (!(await exists(root))) return [];
  const declared = await readDeclaredDependencies(cwd);
  const found = await Promise.all(
    (await installedPackageNames(root)).map((name) =>
      readCandidate(root, name, declared),
    ),
  );
  return found
    .filter((c): c is ModuleCandidate => c !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Keyword packages `anbase.config.ts` does not register yet. */
export async function listUnregisteredCandidates(
  cwd: string,
): Promise<ModuleCandidate[]> {
  const registered = new Set(await listRegisteredPackages(cwd));
  const candidates = await listModuleCandidates(cwd);
  return candidates.filter((c) => !registered.has(c.name));
}

async function installedPackageNames(root: string): Promise<string[]> {
  const names: string[] = [];
  for (const name of await readdirOrEmpty(root)) {
    if (name.startsWith(".")) continue;
    if (!name.startsWith("@")) {
      names.push(name);
      continue;
    }
    for (const inner of await readdirOrEmpty(join(root, name))) {
      if (!inner.startsWith(".")) names.push(`${name}/${inner}`);
    }
  }
  return names;
}

async function readdirOrEmpty(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

async function readJsonObject(
  path: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type DeclaredDependencies = ReadonlyMap<string, DependencyField>;

async function readDeclaredDependencies(
  cwd: string,
): Promise<DeclaredDependencies> {
  const pkg = await readJsonObject(join(cwd, "package.json"));
  const declared = new Map<string, DependencyField>();
  for (const field of DEPENDENCY_FIELDS) {
    const deps = pkg?.[field];
    if (!isRecord(deps)) continue;
    for (const name of Object.keys(deps)) {
      if (!declared.has(name)) declared.set(name, field);
    }
  }
  return declared;
}

async function readCandidate(
  root: string,
  name: string,
  declared: DeclaredDependencies,
): Promise<ModuleCandidate | undefined> {
  const pkg = await readJsonObject(join(root, name, "package.json"));
  if (!pkg) return undefined;
  const { keywords, version, scripts } = pkg;
  if (!Array.isArray(keywords) || !keywords.includes(MODULE_KEYWORD)) {
    return undefined;
  }
  const declaredScripts = isRecord(scripts) ? scripts : {};
  return {
    name,
    version: typeof version === "string" ? version : "unknown",
    declaredIn: declared.get(name),
    installScripts: INSTALL_SCRIPTS.filter(
      (script) => script in declaredScripts,
    ),
  };
}

function mergeModules(
  bundled: ReadonlyArray<Module>,
  project: ReadonlyArray<Module>,
): Module[] {
  const bundledIds = new Set(bundled.map((m) => m.id));
  const merged: Module[] = [...bundled];

  for (const m of project) {
    if (bundledIds.has(m.id)) {
      // Runs before any Ctx exists, so there is no ctx.log to use.
      console.warn(
        `[anbase] Project module "${m.id}" shadows a bundled module of the same id; using bundled.`,
      );
      continue;
    }
    merged.push(m);
  }
  return merged;
}
