import type { LogLevel } from "@anbase/logger/levels";
import { DEFAULT_EXTENSION_FILE, withExtensionExport } from "../extension";
import { sharedConfigSpecifier } from "../paths";
import { DEFAULT_PORTS, LOCALHOST } from "../ports";

const PLACEHOLDER_URL = `postgres://placeholder:placeholder@${LOCALHOST}:${DEFAULT_PORTS.postgres}/placeholder`;

/** The barrel before its extension export; a project that never upgraded still has it. */
export const DB_INDEX_BEFORE_EXTENSION = `export { database } from "./client";
export * from "./schemas";
`;

export function dbIndex(extensionFile: string | undefined): string {
  return withExtensionExport(DB_INDEX_BEFORE_EXTENSION, extensionFile);
}

export const DB_INDEX = dbIndex(DEFAULT_EXTENSION_FILE);

const DB_LOGGER_NAME = "db";

// postgres.js prints a notice it has no handler for with console.log.
function noticeLogging(level: LogLevel): string {
  return `// Server NOTICEs can quote query input, so they reach the logger as their
// severity, code and message only, never stdout.
const logger = createLogger({ name: "${DB_LOGGER_NAME}", level: config.log.level });
const onNotice = logPostgresNotice(logger, { level: "${level}" });
`;
}

export function dbClient(scope: string, noticeLogLevel: LogLevel): string {
  return `import { createLazySingleton, createPostgresDb, logPostgresNotice } from "@anbase/db";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import * as schema from "./schemas";

// The singleton is a lazy proxy: importing this file never opens a
// connection, only the first property access does. The placeholder URL lets
// static tools (drizzle-kit, schema generators) import the module without
// DATABASE_URL; a real query against it fails with ECONNREFUSED instead.
const PLACEHOLDER_URL = "${PLACEHOLDER_URL}";

${noticeLogging(noticeLogLevel)}
export const database = createLazySingleton(() =>
  createPostgresDb({
    url: config.database.url ?? PLACEHOLDER_URL,
    schema,
    onNotice,
  }),
);
`;
}

/** The Bun client before it routed notices to the logger; a project that never upgraded still has it. */
export function dbClientBeforeNotice(scope: string): string {
  return `import { createLazySingleton, createPostgresDb } from "@anbase/db";
import { config } from "${sharedConfigSpecifier(scope)}";
import * as schema from "./schemas";

// The singleton is a lazy proxy: importing this file never opens a
// connection, only the first property access does. The placeholder URL lets
// static tools (drizzle-kit, schema generators) import the module without
// DATABASE_URL; a real query against it fails with ECONNREFUSED instead.
const PLACEHOLDER_URL = "${PLACEHOLDER_URL}";

export const database = createLazySingleton(() =>
  createPostgresDb({ url: config.database.url ?? PLACEHOLDER_URL, schema }),
);
`;
}

export const RUN_WITH_DATABASE = "runWithDatabase";

export const WORKER_DB_INDEX_BEFORE_EXTENSION = `export { database, ${RUN_WITH_DATABASE} } from "./client";
export * from "./schemas";
`;

export function workerDbIndex(extensionFile: string | undefined): string {
  return withExtensionExport(WORKER_DB_INDEX_BEFORE_EXTENSION, extensionFile);
}

export const WORKER_DB_INDEX = workerDbIndex(DEFAULT_EXTENSION_FILE);

// Cloudflare's postgres.js guide (developers.cloudflare.com/hyperdrive/examples/
// connect-to-postgres/postgres-drivers-and-libraries/postgres-js/) sets max 5
// and fetch_types false. Its connection-lifecycle page says the client needs no
// end(): the request's connections close with it.
export function workerDbClient(
  scope: string,
  noticeLogLevel: LogLevel,
): string {
  return `import { createRequestScopedPostgresDb, logPostgresNotice } from "@anbase/db";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import * as schema from "./schemas";

// The placeholder URL lets static tools (drizzle-kit, schema generators)
// import the module without DATABASE_URL; a real query against it fails
// with ECONNREFUSED instead.
const PLACEHOLDER_URL = "${PLACEHOLDER_URL}";

// A Worker request may have six connections opening at once, R2 calls
// included; skipping the type lookup saves a round trip while no column is an
// array type.
const WORKER_CONNECTION = { max: 5, fetch_types: false };

function databaseUrl(): string {
  return config.database.url ?? PLACEHOLDER_URL;
}

${noticeLogging(noticeLogLevel)}
// Outside a Worker request (the Bun entry, scripts) this is one lazy client.
export const database = createRequestScopedPostgresDb({
  fallback: () => ({ url: databaseUrl(), schema }),
  onNotice,
});

/** The part of a Hyperdrive binding a client needs. */
export interface ConnectionBinding {
  readonly connectionString: string;
}

/**
 * Runs \`fn\` on a client of its own: a Worker cannot reuse a connection
 * across requests. Without a binding it connects straight to DATABASE_URL.
 */
export function ${RUN_WITH_DATABASE}<T>(fn: () => T, binding?: ConnectionBinding): T {
  const url = binding?.connectionString ?? databaseUrl();
  return database.runWithPostgresDb({ url, schema, options: WORKER_CONNECTION }, fn);
}
`;
}

/** The Worker client before it routed notices to the logger. */
export function workerDbClientBeforeNotice(scope: string): string {
  return `import { createRequestScopedPostgresDb } from "@anbase/db";
import { config } from "${sharedConfigSpecifier(scope)}";
import * as schema from "./schemas";

// The placeholder URL lets static tools (drizzle-kit, schema generators)
// import the module without DATABASE_URL; a real query against it fails
// with ECONNREFUSED instead.
const PLACEHOLDER_URL = "${PLACEHOLDER_URL}";

// A Worker request may have six connections opening at once, R2 calls
// included; skipping the type lookup saves a round trip while no column is an
// array type.
const WORKER_CONNECTION = { max: 5, fetch_types: false };

function databaseUrl(): string {
  return config.database.url ?? PLACEHOLDER_URL;
}

// Outside a Worker request (the Bun entry, scripts) this is one lazy client.
export const database = createRequestScopedPostgresDb({
  fallback: () => ({ url: databaseUrl(), schema }),
});

/** The part of a Hyperdrive binding a client needs. */
export interface ConnectionBinding {
  readonly connectionString: string;
}

/**
 * Runs \`fn\` on a client of its own: a Worker cannot reuse a connection
 * across requests. Without a binding it connects straight to DATABASE_URL.
 */
export function ${RUN_WITH_DATABASE}<T>(fn: () => T, binding?: ConnectionBinding): T {
  const url = binding?.connectionString ?? databaseUrl();
  return database.runWithPostgresDb({ url, schema, options: WORKER_CONNECTION }, fn);
}
`;
}

export function drizzleConfig(urlEnv: string, migrationsDir: string): string {
  return `import { defineConfig } from "drizzle-kit";

if (!process.env.${urlEnv}) {
  throw new Error("${urlEnv} is not set");
}

export default defineConfig({
  out: "./${migrationsDir}",
  schema: "./src/schemas",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.${urlEnv},
  },
});
`;
}
