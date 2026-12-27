import { readdir } from "node:fs/promises";
import type { LogLevel } from "@anbase/logger/levels";
import type { Ctx, ProjectView, SiblingEvent } from "@anbase/scaffold";
import type { BuiltInModule, BuiltInModuleId } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { BIOME_MODULE_ID } from "../biome";
import {
  addBiomeIgnore,
  patchBiomeConfig,
  removeBiomeIgnore,
} from "../biome-config";
import { type ExtensionAnswers, withExtensionExport } from "../extension";
import { externalSpecs, modulePackages } from "../external-packages";
import {
  ANBASE_DB_PACKAGE,
  BACKEND_DIR,
  COMPOSE_DATA_DIR,
  DATABASE_URL_ENV,
  DB_DIR,
  DB_MIGRATE_SCRIPT,
  DB_SCHEMAS_BARREL,
  dbPackage,
  sharedPackage,
  withRootEnv,
  workspaceSpec,
} from "../paths";
import {
  CONTAINER_PORTS,
  localHost,
  projectPorts,
  publishedPort,
} from "../ports";
import { TYPECHECK_SCRIPT, TYPECHECK_SCRIPT_NAME } from "../toolchain";
import { BACKEND_WORKERS_MODULE_ID } from "../workers";
import {
  type AppRoleAccess,
  type AppRoleState,
  appRoleAnswerSpecs,
  IDENTIFIER,
  IDENTIFIER_FORMAT,
  MIGRATION_URL_ENV_ANSWER,
  PASSWORD,
  PASSWORD_FORMAT,
  resolveAppRole,
  resolveAppRolePassword,
  resolveAppRolePasswordEnv,
  resolveMigrationUrlEnv,
} from "./app-role-answers";
import { MIGRATIONS_DIR, MIGRATIONS_PATH } from "./app-role-migration";
import { appRoleInitdb, appRoleTest } from "./app-role-sources";
import {
  APPEND_ONLY_ALLOW_ANSWER,
  APPEND_ONLY_TABLES_ANSWER,
  appendOnlyAnswerSpecs,
} from "./append-only-answers";
import {
  checkMigrations,
  planMigrations,
  syncMigrations,
} from "./migration-sync";
import { noticeAnswerSpecs, resolveNoticeLogLevel } from "./notice-answers";
import {
  dbExtensionAnswerSpecs,
  dbExtensionFile,
  seedDbExtension,
} from "./seeded";
import { dbClient, dbIndex, drizzleConfig } from "./sources";
import { dbTaskEnv } from "./task-env";
import {
  checkHyperdriveAnswers,
  dropReleasedHyperdrive,
  hyperdriveAnswerSpecs,
  removeWorkerWiring,
  unwireWorker,
  wireWorker,
} from "./worker";

const MODULE_VERSION = "0.10.2";

export const DB_EXTERNAL_PACKAGES = modulePackages([
  "drizzle-orm",
  "postgres",
  "drizzle-kit",
]);

export interface DbAnswers extends ExtensionAnswers {
  acknowledgeExistingDb?: boolean;
  user?: string;
  password?: string;
  database?: string;
  hyperdriveBinding?: string;
  hyperdriveIds?: string;
  noticeLogLevel?: LogLevel;
  appRole?: string;
  appRoleAccess?: AppRoleAccess;
  appRoleSchema?: string;
  revokePublicCreate?: boolean;
  appRoleLedgerRead?: boolean;
  appRolePasswordEnv?: string;
  appRolePassword?: string;
  [MIGRATION_URL_ENV_ANSWER]?: string;
  [APPEND_ONLY_TABLES_ANSWER]?: string;
  [APPEND_ONLY_ALLOW_ANSWER]?: string;
}

const DEFAULT_ACKNOWLEDGE_EXISTING_DB = false;

export const DB_DEFAULTS = {
  user: "postgres",
  password: "postgres",
  database: "app",
} as const;

export type Credentials = Readonly<Record<keyof typeof DB_DEFAULTS, string>>;

const CREDENTIAL_RULES = {
  user: { pattern: IDENTIFIER, format: IDENTIFIER_FORMAT },
  password: { pattern: PASSWORD, format: PASSWORD_FORMAT },
  database: { pattern: IDENTIFIER, format: IDENTIFIER_FORMAT },
} as const satisfies Record<
  keyof typeof DB_DEFAULTS,
  { pattern: RegExp; format: string }
>;

function acknowledgeExistingDb(answers: DbAnswers): boolean {
  return answers.acknowledgeExistingDb ?? DEFAULT_ACKNOWLEDGE_EXISTING_DB;
}

function credential(
  answers: Readonly<Record<string, unknown>>,
  key: keyof typeof DB_DEFAULTS,
): string {
  const value = answers[key] ?? DB_DEFAULTS[key];
  const rule = CREDENTIAL_RULES[key];
  if (typeof value !== "string" || !rule.pattern.test(value)) {
    throw new Error(`db: ${key} must be ${rule.format}, not ${String(value)}.`);
  }
  return value;
}

// Answers come back untyped from the manifest, so each is checked here too.
export function resolveCredentials(
  answers: Readonly<Record<string, unknown>>,
): Credentials {
  return {
    user: credential(answers, "user"),
    password: credential(answers, "password"),
    database: credential(answers, "database"),
  };
}

export function recordedAnswers(
  ctx: ProjectView,
): Readonly<Record<string, unknown>> {
  return ctx.manifest.modules.db?.answers ?? {};
}

export function recordedCredentials(ctx: ProjectView): Credentials {
  return resolveCredentials(recordedAnswers(ctx));
}

function postgresUrl(
  credentials: Credentials,
  host: string,
  port: number,
): string {
  return `postgres://${credentials.user}:${credentials.password}@${host}:${port}/${credentials.database}`;
}

// Where a hand-rolled backend's own db layer is expected to live if this
// project adopted a database before ever running this module. Distinct from
// `packages/db`, which this module owns exclusively.
const BACKEND_DB_DIR = `${BACKEND_DIR}/src/lib/db`;

// Mirrors env-example.ts's own line parsing (skip blank/comment lines, split
// on the first "="): there's no ctx.hasEnv/readEnv, so this reads the same
// two files addEnv ultimately writes to, without writing anything.
async function hasEnvKey(ctx: Ctx, key: string): Promise<boolean> {
  for (const file of [".env.example", ".env"]) {
    if (!(await ctx.exists(file))) continue;
    const content = await ctx.read(file);
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      if (trimmed.slice(0, eq).trim() === key) return true;
    }
  }
  return false;
}

async function hasNonEmptyDir(ctx: Ctx, path: string): Promise<boolean> {
  try {
    const entries = await readdir(ctx.resolve(path));
    return entries.length > 0;
  } catch {
    return false;
  }
}

/**
 * Refuse to scaffold a second, disconnected packages/db onto a project that
 * already has a database layer this module didn't create - a hand-rolled
 * backend db directory, or a DATABASE_URL already recorded in the project's
 * env files. Skipped when db is already in the manifest (idempotent re-apply
 * on a project this module already owns) or when the caller explicitly
 * acknowledges the collision via the `acknowledgeExistingDb` answer
 * (`--answer db.acknowledgeExistingDb=true`).
 */
async function checkForExistingDbLayer(
  ctx: Ctx,
  answers: DbAnswers,
): Promise<void> {
  if (ctx.manifest.modules.db) return;
  if (acknowledgeExistingDb(answers)) return;

  const [existingEnvVar, existingBackendDbDir] = await Promise.all([
    hasEnvKey(ctx, DATABASE_URL_ENV),
    hasNonEmptyDir(ctx, BACKEND_DB_DIR),
  ]);
  if (!existingEnvVar && !existingBackendDbDir) return;

  const found: string[] = [];
  if (existingEnvVar) {
    found.push("a DATABASE_URL already defined in this project's env files");
  }
  if (existingBackendDbDir) {
    found.push(`a non-empty ${BACKEND_DB_DIR} directory`);
  }

  throw new Error(
    `db: refusing to scaffold packages/db - found ${found.join(" and ")}, which looks like a database layer that predates this module. ` +
      "Scaffolding packages/db here would create a second, disconnected Drizzle client with its own migration ledger, and its DATABASE_URL could collide with or mask the one the existing code already reads. " +
      "Reconcile the existing db layer into packages/db first, then re-run this module so it adopts (not replaces) what's there. " +
      "If packages/db alongside the existing layer is genuinely what you want, re-run with --answer db.acknowledgeExistingDb=true to proceed anyway.",
  );
}

// drizzle-kit is a node-shebang bin, so the cwd .env Bun auto-loads never
// reaches it; --env-file does, and the only .env is the workspace root's.
function drizzleKit(command: string): string {
  return withRootEnv(`run drizzle-kit ${command}`);
}

export { DB_MIGRATE_SCRIPT } from "../paths";

const POSTGRES_IMAGE_NAME = "postgres";
const POSTGRES_IMAGE_VARIANT = "alpine";
const POSTGRES_MAJOR = 17;

/** The Postgres image at a major version, in the variant local compose runs. */
export function postgresImage(major: number): string {
  return `${POSTGRES_IMAGE_NAME}:${major}-${POSTGRES_IMAGE_VARIANT}`;
}

/** The Postgres image local compose and CI run. */
export const POSTGRES_IMAGE = postgresImage(POSTGRES_MAJOR);

function postgresService(
  ctx: Ctx,
  credentials: Credentials,
  initdb: InitdbWiring | null,
) {
  const service = {
    image: POSTGRES_IMAGE,
    restart: "unless-stopped",
    ports: [
      publishedPort(ctx, projectPorts(ctx).postgres, CONTAINER_PORTS.postgres),
    ],
    environment: {
      POSTGRES_USER: credentials.user,
      POSTGRES_PASSWORD: credentials.password,
      POSTGRES_DB: credentials.database,
    },
    volumes: [`./${COMPOSE_DATA_DIR}/postgres:/var/lib/postgresql/data`],
    healthcheck: {
      // pg_isready short-circuits the "ready" wait so dependent services don't
      // race the cluster's first startup. interval/timeout/retries match the
      // postgres image's recommended dev defaults.
      // Over TCP, because the image's first start runs a temporary server on the
      // socket only, then restarts: ready there is too early for a migration.
      test: ["CMD-SHELL", `pg_isready -h 127.0.0.1 -U ${credentials.user}`],
      interval: "5s",
      timeout: "5s",
      retries: 5,
      // The first start also creates the cluster, which outlasts the retries
      // on a busy machine and would fail `docker compose up --wait`.
      start_period: "180s",
    },
  };
  if (initdb === null) return service;
  return {
    ...service,
    environment: { ...service.environment, ...initdb.environment },
    volumes: [...service.volumes, initdb.volume],
  };
}

const APP_ROLE_TEST_FILE = "src/app-role.test.ts";
const APP_ROLE_TEST_SCRIPT = "test:app-role";
const INITDB_DIR = `${DB_DIR}/initdb`;
const INITDB_SCRIPT = `${INITDB_DIR}/app-role.sql`;
// The postgres image runs this directory's scripts on its first start.
const INITDB_MOUNT = "/docker-entrypoint-initdb.d";

function migrationUrlEnv(answers: Readonly<Record<string, unknown>>): string {
  return resolveMigrationUrlEnv(answers, DATABASE_URL_ENV);
}

export function localPostgresUrl(ctx: Ctx, credentials: Credentials): string {
  return postgresUrl(credentials, localHost(ctx), projectPorts(ctx).postgres);
}

/** How a generated file names an env var's value: `${NAME}` in .env, a required `${NAME:?...}` in compose. */
type EnvReference = (name: string) => string;

const envFileReference: EnvReference = (name) => `\${${name}}`;
const composeReference: EnvReference = (name) =>
  `\${${name}:?set ${name} in .env}`;

/**
 * Who the runtime's DATABASE_URL connects as: the app role while appRole is
 * set, its password read from the password env var, else the owner.
 */
function runtimeCredentials(
  answers: Readonly<Record<string, unknown>>,
  credentials: Credentials,
  reference: EnvReference,
): Credentials {
  const { role } = resolveAppRole(answers, credentials.user);
  if (role === "") return credentials;
  const password = reference(resolveAppRolePasswordEnv(answers));
  return { ...credentials, user: role, password };
}

async function addAppRolePassword(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
  role: string,
): Promise<void> {
  await ctx.addEnv({
    [resolveAppRolePasswordEnv(answers)]: {
      description: `Password of ${role}, the role DATABASE_URL connects as; the local compose Postgres gives it LOGIN with this password on its first start`,
      value: resolveAppRolePassword(answers),
    },
  });
}

/** Env keys the app-role answers add to .env.example, for revert. */
function appRoleEnvKeys(answers: Readonly<Record<string, unknown>>): string[] {
  const keys = [resolveAppRolePasswordEnv(answers)];
  const urlEnv = migrationUrlEnv(answers);
  if (urlEnv !== DATABASE_URL_ENV) keys.push(urlEnv);
  return keys;
}

async function writeAppRoleTest(
  ctx: Ctx,
  state: AppRoleState,
  ownerUrlEnv: string,
): Promise<void> {
  const path = `${DB_DIR}/${APP_ROLE_TEST_FILE}`;
  if (!(await ctx.exists(path))) {
    await ctx.write(path, appRoleTest({ state, ownerUrlEnv }));
  }
  await ctx.patchPkg(DB_DIR, (pkg) => {
    pkg.scripts ??= {};
    pkg.scripts[APP_ROLE_TEST_SCRIPT] ??= withRootEnv(
      `test ./${APP_ROLE_TEST_FILE}`,
    );
  });
}

async function writeAppRole(
  ctx: Ctx,
  state: AppRoleState,
  urlEnv: string,
  credentials: Credentials,
): Promise<void> {
  const ownerUrl = localPostgresUrl(ctx, credentials);
  if (urlEnv !== DATABASE_URL_ENV) {
    await ctx.addEnv({
      [urlEnv]: {
        description:
          "Postgres URL drizzle-kit migrates with, as the owner role (never the app role or Hyperdrive)",
        required: true,
        value: ownerUrl,
      },
    });
  }
  if (state.role !== "") await writeAppRoleTest(ctx, state, urlEnv);
}

interface InitdbWiring {
  readonly environment: Readonly<Record<string, string>>;
  readonly volume: string;
}

async function writeInitdb(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
  credentials: Credentials,
): Promise<InitdbWiring | null> {
  const { role } = resolveAppRole(answers, credentials.user);
  if (role === "") return null;
  const passwordEnv = resolveAppRolePasswordEnv(answers);
  if (!(await ctx.exists(INITDB_SCRIPT))) {
    await ctx.write(INITDB_SCRIPT, appRoleInitdb({ role, passwordEnv }));
  }
  await addAppRolePassword(ctx, answers, role);
  return {
    environment: {
      [passwordEnv]: composeReference(passwordEnv),
    },
    volume: `./${INITDB_DIR}:${INITDB_MOUNT}:ro`,
  };
}

// Contributed onto the compose module's backend service rather than declared
// with it: DATABASE_URL is overridden inline because the host differs from
// local dev (localhost vs the `postgres` service name on the compose
// network), and neither key means anything without this module.
const POSTGRES_SERVICE = "postgres";

function backendDbWiring(credentials: Credentials) {
  return {
    environment: {
      [DATABASE_URL_ENV]: postgresUrl(
        credentials,
        POSTGRES_SERVICE,
        CONTAINER_PORTS.postgres,
      ),
    },
    depends_on: {
      [POSTGRES_SERVICE]: { condition: "service_healthy" },
    },
  };
}

async function wireCompose(ctx: Ctx): Promise<void> {
  const credentials = recordedCredentials(ctx);
  const initdb = await writeInitdb(ctx, recordedAnswers(ctx), credentials);
  await ctx.addComposeService(
    POSTGRES_SERVICE,
    postgresService(ctx, credentials, initdb),
  );
  const runtime = runtimeCredentials(
    recordedAnswers(ctx),
    credentials,
    composeReference,
  );
  await ctx.patchComposeService("backend", backendDbWiring(runtime));
}

// unpatchComposeService removes by key, so the default credentials name the same keys.
async function unwireCompose(ctx: Ctx): Promise<void> {
  await ctx.removeComposeService(POSTGRES_SERVICE);
  await ctx.unpatchComposeService("backend", backendDbWiring(DB_DEFAULTS));
}

const COMPOSE: BuiltInModuleId = "compose";

const DB_SCHEMAS_INDEX = `// Drizzle table schemas live here. One file per table or domain
// (e.g. user.ts, account.ts). Each file exports its pgTable instance
// and any inferred types, then re-export from this barrel. @anbase/db's
// primaryId/timestamps/softDelete column helpers cover the common columns.
//
// Example:
//   export * from "./user";
export {};
`;

const DB_TSCONFIG = {
  extends: "../../tsconfig.base.json",
  compilerOptions: {
    rootDir: "src",
  },
  include: ["src/**/*"],
};

const dbModule: BuiltInModule<DbAnswers> = {
  id: "db",
  name: "Drizzle + Postgres on @anbase/db",
  description:
    "packages/db over @anbase/db's createPostgresDb + createLazySingleton: drizzle config, lazy client that logs Postgres NOTICEs through @anbase/logger at noticeLogLevel, schemas barrel, and migration-only db:* scripts (no db:push). Refuses to scaffold onto a project that already has a hand-rolled db layer unless acknowledged. With backend-workers, the client opens one connection per Worker request, through a Hyperdrive binding per environment when hyperdriveIds names one.",
  category: "db",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared"],
  // Not a `requires`: the db package is useful without containers. When
  // compose is present, in either apply order, this module contributes its
  // own postgres service and the backend's connection wiring.
  observes: [COMPOSE, BIOME_MODULE_ID, BACKEND_WORKERS_MODULE_ID],
  defaultEnabled: true,
  taskEnv: dbTaskEnv,
  answerSpecs: {
    acknowledgeExistingDb: {
      kind: "boolean",
      description:
        "Scaffold packages/db even though another db layer exists (default: false).",
      default: DEFAULT_ACKNOWLEDGE_EXISTING_DB,
    },
    user: {
      kind: "text",
      pattern: IDENTIFIER,
      format: IDENTIFIER_FORMAT,
      description: `Postgres role the local container creates and DATABASE_URL connects as (default: ${DB_DEFAULTS.user}).`,
      default: DB_DEFAULTS.user,
    },
    password: {
      kind: "text",
      pattern: PASSWORD,
      format: PASSWORD_FORMAT,
      description: `Password for the local Postgres role; a dev credential, not a secret (default: ${DB_DEFAULTS.password}).`,
      default: DB_DEFAULTS.password,
    },
    database: {
      kind: "text",
      pattern: IDENTIFIER,
      format: IDENTIFIER_FORMAT,
      description: `Database the local container creates and DATABASE_URL names (default: ${DB_DEFAULTS.database}).`,
      default: DB_DEFAULTS.database,
    },
    ...hyperdriveAnswerSpecs,
    ...noticeAnswerSpecs,
    ...appRoleAnswerSpecs,
    ...appendOnlyAnswerSpecs,
    ...dbExtensionAnswerSpecs,
  },

  async apply(ctx: Ctx, answers: DbAnswers) {
    const credentials = resolveCredentials(answers);
    const appRole = resolveAppRole(answers, credentials.user);
    const urlEnv = migrationUrlEnv(answers);
    // Only the compose wiring uses them, but a bad value must fail before any write.
    resolveAppRolePasswordEnv(answers);
    resolveAppRolePassword(answers);
    checkHyperdriveAnswers(ctx, answers);
    const noticeLogLevel = resolveNoticeLogLevel(answers);
    await checkForExistingDbLayer(ctx, answers);
    await checkMigrations(ctx, answers);
    await dropReleasedHyperdrive(ctx, recordedAnswers(ctx), answers);

    const dir = DB_DIR;

    await ctx.patchPkg(
      dir,
      (pkg) => {
        pkg.name ??= dbPackage(ctx.scope);
        pkg.version ??= "0.0.0";
        pkg.private ??= true;
        pkg.type ??= "module";
        const exports =
          (pkg.exports as Record<string, unknown> | undefined) ?? {};
        pkg.exports = {
          ".": "./src/index.ts",
          "./schemas": "./src/schemas/index.ts",
          ...exports,
        };
        pkg.scripts ??= {};
        pkg.scripts[TYPECHECK_SCRIPT_NAME] ??= TYPECHECK_SCRIPT;
        // Migration-ledger flow only: no db:push (bypasses the ledger and
        // drifts environments) and no db:pull.
        pkg.scripts["db:generate"] ??= drizzleKit("generate");
        pkg.scripts[DB_MIGRATE_SCRIPT] ??= drizzleKit("migrate");
        pkg.scripts["db:check"] ??= drizzleKit("check");
        pkg.scripts["db:studio"] ??= drizzleKit("studio");
      },
      { create: true },
    );

    if (!(await ctx.exists(`${dir}/tsconfig.json`))) {
      await ctx.write(
        `${dir}/tsconfig.json`,
        `${JSON.stringify(DB_TSCONFIG, null, 2)}\n`,
      );
    }
    if (!(await ctx.exists(`${dir}/drizzle.config.ts`))) {
      await ctx.write(
        `${dir}/drizzle.config.ts`,
        drizzleConfig(urlEnv, MIGRATIONS_DIR),
      );
    }
    const extension = dbExtensionFile(answers);
    if (!(await ctx.exists(`${dir}/src/index.ts`))) {
      await ctx.write(`${dir}/src/index.ts`, dbIndex(extension));
    }
    if (!(await ctx.exists(`${dir}/src/client.ts`))) {
      await ctx.write(
        `${dir}/src/client.ts`,
        dbClient(ctx.scope, noticeLogLevel),
      );
    }
    if (!(await ctx.exists(DB_SCHEMAS_BARREL))) {
      await ctx.write(
        DB_SCHEMAS_BARREL,
        withExtensionExport(DB_SCHEMAS_INDEX, extension),
      );
    }
    await seedDbExtension(ctx, dir, extension);

    // drizzle-orm and postgres are @anbase/db's peer dependencies - the
    // generated project owns the single copy both it and @anbase/db share.
    await ctx.bunAdd(dir, [
      workspaceSpec(sharedPackage(ctx.scope)),
      anbaseSpec(ANBASE_DB_PACKAGE),
      anbaseSpec("@anbase/logger"),
      ...(await externalSpecs(ctx, dir, DB_EXTERNAL_PACKAGES, [
        "drizzle-orm",
        "postgres",
      ])),
    ]);
    await ctx.bunAddDev(
      dir,
      await externalSpecs(ctx, dir, DB_EXTERNAL_PACKAGES, ["drizzle-kit"]),
    );

    // The password precedes DATABASE_URL, which reads it, so a reader that
    // expands only earlier lines resolves it too; Bun expands either order.
    if (appRole.role !== "")
      await addAppRolePassword(ctx, answers, appRole.role);
    const runtime = runtimeCredentials(answers, credentials, envFileReference);
    await ctx.addEnv({
      [DATABASE_URL_ENV]: {
        description: "Postgres connection URL",
        required: true,
        value: localPostgresUrl(ctx, runtime),
      },
    });

    await writeAppRole(ctx, appRole, urlEnv, credentials);
    await syncMigrations(ctx, answers);

    // drizzle-kit writes its meta JSON in its own format; linting a generated
    // artifact fails `bun run lint` right after the first db:generate.
    await patchBiomeConfig(ctx, addBiomeIgnore(MIGRATIONS_PATH));
  },

  async revert(ctx: Ctx, answers: DbAnswers) {
    // Wipe the whole packages/db/ tree (we own the dir + its package.json
    // + every file in it). DATABASE_URL gets commented out so the user
    // can uncomment to restore the connection string.
    await ctx.deleteDir(DB_DIR);
    await ctx.removeEnv([DATABASE_URL_ENV, ...appRoleEnvKeys(answers)]);
    await unwireCompose(ctx);
    await patchBiomeConfig(ctx, removeBiomeIgnore(MIGRATIONS_PATH));
    await removeWorkerWiring(ctx, answers);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === COMPOSE) await wireCompose(ctx);
    if (sibling.id === BIOME_MODULE_ID) {
      await patchBiomeConfig(ctx, addBiomeIgnore(MIGRATIONS_PATH));
    }
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) {
      await wireWorker(ctx, recordedAnswers(ctx));
    }
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === COMPOSE) await unwireCompose(ctx);
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) {
      await unwireWorker(ctx, recordedAnswers(ctx));
    }
  },

  // `anbase upgrade` renders without running drizzle-kit, so the grants
  // migration is written here, on the project, once the answers are recorded.
  upgrade: {
    plan: planMigrations,
    apply: syncMigrations,
  },
};

export default dbModule;
