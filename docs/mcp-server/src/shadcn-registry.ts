import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { UnprocessableError, type ValidationIssue } from "@anbase/errors";
import { z } from "zod";
import { readPackageVersion } from "./sources/files";

// import.meta.dir, not process.cwd(): clients launch this server from their own directory.
const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

/** Where the shadcn registry `@anbase/cli` ships lives, installed and in this checkout. */
export const SHADCN_REGISTRY_DEFAULTS = {
  packageId: "cli",
  dir: "registry",
  catalogName: "registry",
  checkoutPackageDir: join(REPO_ROOT, "packages", "cli"),
} as const;

/** The shadcn CLI version the add commands name; the docs' examples use the same one. */
export const SHADCN_CLI_VERSION = "4.21.1";

export const SHADCN_REGISTRY_SOURCE = {
  installed: "installed",
  checkout: "checkout",
} as const;
export const SHADCN_REGISTRY_SOURCES = Object.values(SHADCN_REGISTRY_SOURCE);
export type ShadcnRegistrySource =
  (typeof SHADCN_REGISTRY_SOURCE)[keyof typeof SHADCN_REGISTRY_SOURCE];

/** The `categories` anbase's registry tags each item with. */
export const SHADCN_ITEM_CATEGORIES = ["copy-source", "package"] as const;

/** Item names are the file names the registry writes: never a path. */
export const SHADCN_ITEM_NAME = /^[a-z0-9][a-z0-9-]*$/;

export const SHADCN_REGISTRY_INVALID_CODE = "shadcn_registry_invalid";

const JSON_SUFFIX = ".json";
const NODE_MODULES = "node_modules";
const MISSING_FILE = "ENOENT";

export interface ShadcnRegistryLocation {
  readonly dir: string;
  readonly version: string | null;
  readonly source: ShadcnRegistrySource;
}

const catalogSchema = z.object({
  name: z.string(),
  homepage: z.string(),
  items: z.array(
    z.object({
      name: z.string().regex(SHADCN_ITEM_NAME),
      type: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      categories: z.array(z.string()).optional(),
      meta: z
        .object({ anbaseRequires: z.array(z.string()).optional() })
        .passthrough()
        .optional(),
    }),
  ),
});

const itemSchema = z
  .object({ name: z.string(), type: z.string() })
  .passthrough();

export type ShadcnCatalog = z.infer<typeof catalogSchema>;
export type ShadcnCatalogItem = ShadcnCatalog["items"][number];

function catalogFile(dir: string): string {
  return join(dir, `${SHADCN_REGISTRY_DEFAULTS.catalogName}${JSON_SUFFIX}`);
}

function registryIn(packageDir: string): string | undefined {
  const dir = join(packageDir, SHADCN_REGISTRY_DEFAULTS.dir);
  return existsSync(catalogFile(dir)) ? dir : undefined;
}

/** The nearest installed `<scope>/cli` with a registry, walking up from `projectDir`; else this checkout's. */
export async function locateShadcnRegistry(
  projectDir: string,
  scope: string,
): Promise<ShadcnRegistryLocation | undefined> {
  let current = projectDir;
  while (true) {
    const packageDir = join(
      current,
      NODE_MODULES,
      scope,
      SHADCN_REGISTRY_DEFAULTS.packageId,
    );
    const dir = registryIn(packageDir);
    if (dir) {
      const version = await readPackageVersion(packageDir);
      return { dir, version, source: SHADCN_REGISTRY_SOURCE.installed };
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  const checkout = SHADCN_REGISTRY_DEFAULTS.checkoutPackageDir;
  const dir = registryIn(checkout);
  if (!dir) return undefined;
  return {
    dir,
    version: await readPackageVersion(checkout),
    source: SHADCN_REGISTRY_SOURCE.checkout,
  };
}

function invalid(path: string, issues: ValidationIssue[]): UnprocessableError {
  return new UnprocessableError(
    issues,
    `${path} is not a valid shadcn registry file. Reinstall @anbase/cli, or regenerate the registry.`,
    { path },
    SHADCN_REGISTRY_INVALID_CODE,
  );
}

/** The parsed file, `undefined` when it does not exist; unreadable JSON throws a coded error. */
async function readJson(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    const missing =
      err instanceof Error && "code" in err && err.code === MISSING_FILE;
    if (missing) return undefined;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw invalid(path, [{ path: "", message }]);
  }
}

function parsed<T>(path: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  throw invalid(path, issues);
}

export async function readShadcnCatalog(
  location: ShadcnRegistryLocation,
): Promise<ShadcnCatalog> {
  const path = catalogFile(location.dir);
  return parsed(path, catalogSchema, await readJson(path));
}

export function shadcnItemFile(
  location: ShadcnRegistryLocation,
  name: string,
): string {
  const isItem =
    SHADCN_ITEM_NAME.test(name) &&
    name !== SHADCN_REGISTRY_DEFAULTS.catalogName;
  if (!isItem) throw new Error(`"${name}" is not a registry item name.`);
  return join(location.dir, `${name}${JSON_SUFFIX}`);
}

/** The item as shadcn reads it, `undefined` when the registry has no such file. */
export async function readShadcnItem(
  location: ShadcnRegistryLocation,
  name: string,
): Promise<Record<string, unknown> | undefined> {
  const path = shadcnItemFile(location, name);
  const value = await readJson(path);
  if (value === undefined) return undefined;
  return parsed(path, itemSchema, value);
}
