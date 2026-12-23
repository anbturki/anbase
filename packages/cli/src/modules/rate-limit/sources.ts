import { BACKEND_DIR, DB_SCHEMAS_DIR } from "../paths";
import {
  RATE_LIMIT_STORAGE,
  RATE_LIMIT_STORAGES,
  type RateLimitStorage,
  type RateLimitTablePlan,
} from "./answers";

/** The schema file rate-limit writes into the db package's schemas directory. */
export const RATE_LIMIT_SCHEMA_FILE = "rate-limit";
export const RATE_LIMIT_SCHEMA_PATH = `${DB_SCHEMAS_DIR}/${RATE_LIMIT_SCHEMA_FILE}.ts`;
export const RATE_LIMIT_LIB_PATH = `${BACKEND_DIR}/src/lib/rate-limit.ts`;

export const RATE_LIMIT_TABLE_EXPORT = "rateLimits";
export const RATE_LIMIT_PG_SCHEMA_EXPORT = "rateLimitSchema";

const DRIZZLE_ENTRY = "@anbase/rate-limit/drizzle-postgres";

const TABLE_NOTE =
  "// Rows are updated in place on every admit; pruneRateLimits() deletes ended windows.";

function tableOptions(table: RateLimitTablePlan, schemaRef: string | null) {
  const lines = [`  tableName: ${JSON.stringify(table.tableName)},`];
  if (schemaRef !== null) lines.push(`  schema: ${schemaRef},`);
  return lines.join("\n");
}

// drizzle-kit emits CREATE SCHEMA only for a pgSchema the schema files export
// (drizzle-kit 0.31 bin.cjs prepareFromExports), so the schema is exported too.
export function rateLimitSchemaFile(table: RateLimitTablePlan): string {
  if (table.schema === "") {
    return `import { createRateLimitTable } from "${DRIZZLE_ENTRY}";

${TABLE_NOTE}
export const ${RATE_LIMIT_TABLE_EXPORT} = createRateLimitTable({
${tableOptions(table, null)}
});
`;
  }
  return `import { createRateLimitTable } from "${DRIZZLE_ENTRY}";
import { pgSchema } from "drizzle-orm/pg-core";

export const ${RATE_LIMIT_PG_SCHEMA_EXPORT} = pgSchema(${JSON.stringify(table.schema)});

${TABLE_NOTE}
export const ${RATE_LIMIT_TABLE_EXPORT} = createRateLimitTable({
${tableOptions(table, `${RATE_LIMIT_PG_SCHEMA_EXPORT}.schemaName`)}
});
`;
}

const OPTIONS_AND_PLUGIN = `export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  /** Keeps limiters that share one store apart, e.g. "sign-in:". */
  keyPrefix?: string;
}

/**
 * @anbase/elysia's rateLimit route macro on a limiter of its own. Mount each
 * on its own Elysia instance: two on one instance share the later limiter.
 */
export function rateLimitPlugin(options: RateLimiterOptions, guard?: RateLimitGuardOptions) {
  return rateLimitGuard(rateLimiter(options), guard);
}
`;

function memoryLib(): string {
  return `import { type RateLimitGuardOptions, rateLimitGuard } from "@anbase/elysia";
import { memoryRateLimiter, type RateLimiterPort } from "@anbase/rate-limit";

${OPTIONS_AND_PLUGIN}
/**
 * Counts in this process's memory, so keyPrefix is not needed: no two
 * limiters share counts. On Cloudflare Workers each isolate counts alone and
 * the limit is not enforced; keep the counts in the database there.
 */
export function rateLimiter(options: RateLimiterOptions): RateLimiterPort {
  return memoryRateLimiter({ limit: options.limit, windowMs: options.windowMs });
}
`;
}

function databaseLib(dbPackage: string): string {
  return `import { type RateLimitGuardOptions, rateLimitGuard } from "@anbase/elysia";
import type { RateLimiterPort } from "@anbase/rate-limit";
import {
  type DrizzlePostgresRateLimitExecutor,
  drizzlePostgresRateLimiter,
  pruneExpiredRateLimits,
} from "${DRIZZLE_ENTRY}";
import { database, ${RATE_LIMIT_TABLE_EXPORT} } from "${dbPackage}";

// Reads database.db on every call, so importing this file opens no
// connection and a Worker request uses its own client.
const executor: DrizzlePostgresRateLimitExecutor = {
  insert: (table) => database.db.insert(table),
  delete: (table) => database.db.delete(table),
};

${OPTIONS_AND_PLUGIN}
/** Counts in the ${RATE_LIMIT_TABLE_EXPORT} table, so every instance shares them. */
export function rateLimiter(options: RateLimiterOptions): RateLimiterPort {
  return drizzlePostgresRateLimiter({
    db: executor,
    table: ${RATE_LIMIT_TABLE_EXPORT},
    ...options,
  });
}

/** Deletes the rows whose window has ended; run it on a schedule. Returns how many. */
export function pruneRateLimits(): Promise<number> {
  return pruneExpiredRateLimits({ db: executor, table: ${RATE_LIMIT_TABLE_EXPORT} });
}
`;
}

export function rateLimitLibFile(
  storage: RateLimitStorage,
  dbPackage: string,
): string {
  if (storage === RATE_LIMIT_STORAGE.database) return databaseLib(dbPackage);
  return memoryLib();
}

/** Every storage's render, so a switch rewrites the file only while unedited. */
export function rateLimitLibFiles(dbPackage: string): string[] {
  return RATE_LIMIT_STORAGES.map((storage) =>
    rateLimitLibFile(storage, dbPackage),
  );
}
