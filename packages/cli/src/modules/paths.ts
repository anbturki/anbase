export const CLIENT_DIR = "apps/client";

/** The client's Next.js config, which `withPreset` and the plugin wrappers edit. */
export const CLIENT_NEXT_CONFIG = `${CLIENT_DIR}/next.config.ts`;

/** The packages/db script that applies the migrations. */
export const DB_MIGRATE_SCRIPT = "db:migrate";

/** The packages/db script that writes a migration from the schema. */
export const DB_GENERATE_SCRIPT = "db:generate";

/** The root script that readies the project for its first run (`anbase setup`). */
export const SETUP_SCRIPT = "setup";

export const BACKEND_DIR = "apps/backend";

/** The workspace root's .env, seen from an `apps/*` or `packages/*` member. */
export const ROOT_ENV_FROM_MEMBER = "../../.env";

/** `command` run by bun with the workspace root's .env loaded, from a member. */
export function withRootEnv(command: string): string {
  return `bun --env-file=${ROOT_ENV_FROM_MEMBER} ${command}`;
}

export const CLIENT_GLOBALS_CSS = `${CLIENT_DIR}/src/app/globals.css`;

export const CLIENT_LAYOUT = `${CLIENT_DIR}/src/app/layout.tsx`;

export const SHARED_DIR = "packages/shared";

export const DB_DIR = "packages/db";

/** Where compose services keep their local state; never committed, never copied by a dry run. */
export const COMPOSE_DATA_DIR = "volumes";

export const DB_SCHEMAS_DIR = `${DB_DIR}/src/schemas`;

/** The barrel every module's drizzle schema is exported from. */
export const DB_SCHEMAS_BARREL = `${DB_SCHEMAS_DIR}/index.ts`;

/** The Bun entry the backend module generates. */
export const BACKEND_ENTRY = `${BACKEND_DIR}/src/index.ts`;

export const BACKEND_ROUTES_DIR = `${BACKEND_DIR}/src/routes`;

/** The barrel every module's backend routes are mounted on. */
export const BACKEND_ROUTES_BARREL = `${BACKEND_ROUTES_DIR}/index.ts`;

export const API_URL_ENV = "NEXT_PUBLIC_API_URL";

export const DATABASE_URL_ENV = "DATABASE_URL";

export const WEB_APP_URL_ENV = "WEB_APP_URL";

/** better-auth reads its baseURL from this variable itself (better-auth dist/utils/url.mjs). */
export const BETTER_AUTH_URL_ENV = "BETTER_AUTH_URL";

/** The backend's internal mount; nothing a user sees may sit under it. */
export const API_MOUNT = "/api";

export const WEBHOOKS_MOUNT = `${API_MOUNT}/webhooks`;

/** The package generated backend code imports its Elysia runtime and plugins from. */
export const ELYSIA_PACKAGE = "@anbase/elysia";

export const REVERSE_PROXY_PACKAGE = "@anbase/reverse-proxy";

/** The Next.js-on-Workers adapter the client Worker runs on. */
export const OPENNEXT_PACKAGE = "@opennextjs/cloudflare";

export const WRANGLER_PACKAGE = "wrangler";

const SHARED_PACKAGE = "shared";

/** The shared workspace package's name, which every module importing it uses. */
export function sharedPackage(scope: string): string {
  return `${scope}/${SHARED_PACKAGE}`;
}

/** The published database library generated code imports (createPostgresDb, ...); not the project's own db package. */
export const ANBASE_DB_PACKAGE = "@anbase/db";

/** The package generated resources are built on. */
export const RESOURCE_PACKAGE = "@anbase/resource";

/** The package generated backend code logs through. */
export const LOGGER_PACKAGE = "@anbase/logger";

const DB_PACKAGE_NAME = "db";

/** The project's own db workspace package (`<scope>/db`), which every module importing it uses. */
export function dbPackage(scope: string): string {
  return `${scope}/${DB_PACKAGE_NAME}`;
}

export function sharedConfigSpecifier(scope: string): string {
  return `${sharedPackage(scope)}/config`;
}

export function workspaceSpec(name: string): string {
  return `${name}@workspace:*`;
}
