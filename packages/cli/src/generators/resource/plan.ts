import { posix } from "node:path";
import {
  type ChainEditRefusal,
  type Ctx,
  mountInChain,
  readPkg,
} from "@anbase/scaffold";
import {
  AUTH_CONFIG_FILE,
  AUTH_CONFIG_PATH,
  AUTH_MODULE_ID,
} from "../../modules/auth/files";
import { BACKEND_MODULE_ID } from "../../modules/backend/module-id";
import { DB_MODULE_ID } from "../../modules/db/worker";
import { declaredNames } from "../../modules/external-packages";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_BARREL,
  DB_DIR,
  DB_SCHEMAS_BARREL,
  DB_SCHEMAS_DIR,
  dbPackage,
  ELYSIA_PACKAGE,
  LOGGER_PACKAGE,
  RESOURCE_PACKAGE,
  workspaceSpec,
} from "../../modules/paths";
import {
  ANBASE_DEP_VERSIONS,
  type AnbaseDep,
  anbaseSpec,
} from "../../versions";
import {
  RESOURCE_ANSWER_KEYS,
  RESOURCE_GENERATOR_ID,
  type ResourceLayout,
  TEST_KIND,
} from "./answers";
import { type ResourceNames, resourceNames } from "./names";
import { RESOURCE_EXTERNAL_PACKAGES } from "./packages";
import type { ResolvedResource } from "./resolve";
import type { AuthWiring, RenderContext } from "./templates/context";
import {
  FEATURE_FILES,
  featureExports,
  repositorySource,
  routesSource,
  schemasSource,
  serviceSource,
} from "./templates/feature";
import { routesTestSource } from "./templates/routes-test";
import { serviceTestSource } from "./templates/service-test";
import { SESSION_EXPORT, sessionSource } from "./templates/session";
import { tableSource } from "./templates/table";

const ANBASE_IMPORTS: readonly AnbaseDep[] = [
  RESOURCE_PACKAGE,
  ELYSIA_PACKAGE,
  LOGGER_PACKAGE,
];

/** The modules a resource is built on: its table lives in db, its routes in backend. */
export const RESOURCE_PREREQUISITES = [
  DB_MODULE_ID,
  BACKEND_MODULE_ID,
] as const;

const TS_EXTENSION = ".ts";

/** Where each layout puts one resource's backend files, under the `dir` answer. */
const LAYOUT_DIRS = {
  feature: (dir: string, names: ResourceNames) => `${dir}/${names.kebab}`,
} as const satisfies Record<
  ResourceLayout,
  (dir: string, names: ResourceNames) => string
>;
const PACKAGE_JSON = "package.json";
const MOUNT_HINT = `Make ${BACKEND_ROUTES_BARREL} export its new Elysia() chain as the backend module generates it, or mount the routes by hand.`;
const TEST_SUFFIX = ".test.ts";
const SESSION_FILE = "session";
const BACKEND_SOURCE = `${BACKEND_DIR}/src`;

export interface PlannedFile {
  readonly path: string;
  readonly content: string;
}

/** A file this run edits in place, as it was and as it will be. */
export interface PlannedEdit {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

export interface ResourcePlan {
  readonly context: RenderContext;
  /** Files the resource owns: refused when any one exists. */
  readonly files: readonly PlannedFile[];
  /** Shared files written only when absent (the session guard). */
  readonly shared: readonly PlannedFile[];
  readonly edits: readonly PlannedEdit[];
  /** `name@range` installs in the backend; empty when it declares them all. */
  readonly installs: readonly string[];
}

/** Why a plan cannot be written: the barrel a file mounts on is not in a shape the generator edits. */
export class ResourcePlanError extends Error {
  constructor(
    message: string,
    readonly path: string,
    /** What to do about it. */
    readonly hint: string,
    readonly reason?: ChainEditRefusal,
  ) {
    super(message);
    this.name = "ResourcePlanError";
  }
}

function relativeSpecifier(fromFile: string, toFile: string): string {
  const relative = posix.relative(posix.dirname(fromFile), toFile);
  const specifier = relative.startsWith(".") ? relative : `./${relative}`;
  return specifier.endsWith(TS_EXTENSION)
    ? specifier.slice(0, -TS_EXTENSION.length)
    : specifier;
}

async function dbPackageName(ctx: Ctx): Promise<string> {
  if (!(await ctx.exists(`${DB_DIR}/${PACKAGE_JSON}`))) {
    return dbPackage(ctx.scope);
  }
  const pkg = await readPkg(ctx.resolve(DB_DIR, PACKAGE_JSON));
  return pkg.name ?? dbPackage(ctx.scope);
}

function authWiring(ctx: Ctx, sessionFile: string): AuthWiring | null {
  const recorded = ctx.manifest.modules[AUTH_MODULE_ID];
  if (recorded === undefined) return null;
  return {
    specifier: relativeSpecifier(sessionFile, AUTH_CONFIG_PATH),
    exported: AUTH_CONFIG_FILE.exported,
    organizations: recorded.answers?.organizations === true,
  };
}

function minimumOf(range: string): string | undefined {
  return /^[\^~]?(\d+\.\d+\.\d+)$/.exec(range)?.[1];
}

/** True when the declared range starts below the one the generated code needs. */
function isBelow(declared: string, wanted: string): boolean {
  const have = minimumOf(declared);
  const need = minimumOf(wanted);
  if (have === undefined || need === undefined) return false;
  return Bun.semver.order(have, need) < 0;
}

async function plannedInstalls(ctx: Ctx, db: string): Promise<string[]> {
  const declared = await declaredNames(ctx, BACKEND_DIR);
  const pinned = new Set(ctx.manifest.pinned ?? []);
  const pkg = await readPkg(ctx.resolve(BACKEND_DIR, PACKAGE_JSON));
  const ranges = { ...pkg.devDependencies, ...pkg.dependencies };
  const installs: string[] = [];
  for (const name of ANBASE_IMPORTS) {
    const range = ranges[name];
    const missing = !declared.has(name);
    const behind =
      range !== undefined &&
      !pinned.has(name) &&
      isBelow(range, ANBASE_DEP_VERSIONS[name]);
    if (missing || behind) installs.push(anbaseSpec(name));
  }
  if (!declared.has(db)) installs.push(workspaceSpec(db));
  for (const { name, range } of RESOURCE_EXTERNAL_PACKAGES) {
    if (!declared.has(name)) installs.push(`${name}@${range}`);
  }
  return installs;
}

function schemasBarrelEdit(source: string, file: string): string {
  const line = `export * from "./${file}";`;
  const needsBreak = source !== "" && !source.endsWith("\n");
  const before = needsBreak ? `${source}\n` : source;
  return `${before}${line}\n`;
}

function featureFiles(
  context: RenderContext,
  featureDir: string,
): PlannedFile[] {
  const { resource } = context;
  const path = (stem: string) => `${featureDir}/${stem}${TS_EXTENSION}`;
  const files: PlannedFile[] = [
    { path: path(FEATURE_FILES.schemas), content: schemasSource(context) },
    {
      path: path(FEATURE_FILES.repository),
      content: repositorySource(context),
    },
    { path: path(FEATURE_FILES.service), content: serviceSource(context) },
    { path: path(FEATURE_FILES.routes), content: routesSource(context) },
  ];
  if (resource.tests.includes(TEST_KIND.service)) {
    files.push({
      path: `${featureDir}/${FEATURE_FILES.service}${TEST_SUFFIX}`,
      content: serviceTestSource(context),
    });
  }
  if (resource.tests.includes(TEST_KIND.route)) {
    files.push({
      path: `${featureDir}/${FEATURE_FILES.routes}${TEST_SUFFIX}`,
      content: routesTestSource(context),
    });
  }
  return files;
}

async function routesBarrelEdit(
  ctx: Ctx,
  context: RenderContext,
  routesFile: string,
): Promise<PlannedEdit> {
  if (!(await ctx.exists(BACKEND_ROUTES_BARREL))) {
    throw new ResourcePlanError(
      `${BACKEND_ROUTES_BARREL} does not exist, so the routes have nowhere to mount.`,
      BACKEND_ROUTES_BARREL,
      MOUNT_HINT,
    );
  }
  const before = await ctx.read(BACKEND_ROUTES_BARREL);
  const mounted = mountInChain(before, {
    identifier: featureExports(context).routes,
    from: relativeSpecifier(BACKEND_ROUTES_BARREL, routesFile),
  });
  if (!mounted.ok) {
    throw new ResourcePlanError(
      `${BACKEND_ROUTES_BARREL} could not take the routes (${mounted.reason}).`,
      BACKEND_ROUTES_BARREL,
      MOUNT_HINT,
      mounted.reason,
    );
  }
  return { path: BACKEND_ROUTES_BARREL, before, after: mounted.source };
}

/**
 * The session file every resource's routes import: written when absent; an
 * existing one must export the guard, or it is some other file of the
 * project's at that path.
 */
async function sharedSession(
  ctx: Ctx,
  sessionFile: string,
  context: RenderContext,
): Promise<PlannedFile[]> {
  if (!(await ctx.exists(sessionFile))) {
    return [{ path: sessionFile, content: sessionSource(context.auth) }];
  }
  const source = await ctx.read(sessionFile);
  if (source.includes(`export const ${SESSION_EXPORT}`)) return [];
  throw new ResourcePlanError(
    `${sessionFile} already exists and exports no ${SESSION_EXPORT}, so the routes would import a guard that is not there.`,
    sessionFile,
    `Pick another ${RESOURCE_GENERATOR_ID}.${RESOURCE_ANSWER_KEYS.dir}, or move that file.`,
  );
}

/** Where a resource's files go, from its names and its `dir` and `layout` answers. */
export function resourcePaths(
  names: ResourceNames,
  dir: string,
  layout: ResourceLayout,
) {
  const base = `${BACKEND_SOURCE}/${dir}`;
  const featureDir = LAYOUT_DIRS[layout](base, names);
  return {
    featureDir,
    sessionFile: `${base}/${SESSION_FILE}${TS_EXTENSION}`,
    routesFile: `${featureDir}/${FEATURE_FILES.routes}${TS_EXTENSION}`,
    tableFile: `${DB_SCHEMAS_DIR}/${names.kebab}${TS_EXTENSION}`,
  };
}

/** Every file, edit and install generating `resource` would make, from reads only. */
export async function planResource(
  ctx: Ctx,
  resource: ResolvedResource,
): Promise<ResourcePlan> {
  const names = resourceNames(resource.name, resource.answers.plural);
  const { featureDir, sessionFile, routesFile, tableFile } = resourcePaths(
    names,
    resource.answers.dir,
    resource.answers.layout,
  );
  const db = await dbPackageName(ctx);
  const context: RenderContext = {
    resource,
    names,
    dbPackage: db,
    sessionSpecifier: relativeSpecifier(routesFile, sessionFile),
    auth: authWiring(ctx, sessionFile),
  };
  const files = [
    { path: tableFile, content: tableSource(context) },
    ...featureFiles(context, featureDir),
  ];
  const shared = await sharedSession(ctx, sessionFile, context);
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) {
    throw new ResourcePlanError(
      `${DB_SCHEMAS_BARREL} does not exist, so drizzle-kit would never see the table.`,
      DB_SCHEMAS_BARREL,
      `Restore ${DB_SCHEMAS_BARREL}, the barrel the db package exports its tables from.`,
    );
  }
  const schemas = await ctx.read(DB_SCHEMAS_BARREL);
  const edits = [
    {
      path: DB_SCHEMAS_BARREL,
      before: schemas,
      after: schemasBarrelEdit(schemas, names.kebab),
    },
    await routesBarrelEdit(ctx, context, routesFile),
  ];
  return {
    context,
    files,
    shared,
    edits,
    installs: await plannedInstalls(ctx, db),
  };
}
