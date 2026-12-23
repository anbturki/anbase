import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Options, type Sql } from "postgres";
import {
  dropPostgresNotice,
  type PostgresNoticeHandler,
} from "./postgres-notice";

export type PostgresDbConfig<TSchema extends Record<string, unknown>> = {
  url: string;
  schema: TSchema;
  options?: Options<Record<string, never>>;
  /** Receives every server NOTICE; wins over `options.onnotice`. Without either, notices are dropped. */
  onNotice?: PostgresNoticeHandler;
};

export type PostgresDb<TSchema extends Record<string, unknown>> = {
  db: PostgresJsDatabase<TSchema> & { $client: Sql };
  queryClient: Sql;
};

/**
 * Deliberately has no notion of "runtime" - the same call builds the pair
 * whether it's invoked once at module scope (Bun, wrapped in
 * createLazySingleton) or fresh per request (Cloudflare Workers, where a
 * binding like Hyperdrive's connection string is only reachable inside
 * fetch()). `options` has no defaults here besides `onnotice`: a
 * direct-Postgres connection and a transaction-mode pooler (e.g. Neon's
 * PgBouncer) need different `prepare` values, and that varies by what's on
 * the other end of the connection, not by which JS runtime is running.
 */
export function createPostgresDb<TSchema extends Record<string, unknown>>(
  config: PostgresDbConfig<TSchema>,
): PostgresDb<TSchema> {
  const onnotice =
    config.onNotice ?? config.options?.onnotice ?? dropPostgresNotice;
  const queryClient = postgres(config.url, { ...config.options, onnotice });
  return { db: drizzle(queryClient, { schema: config.schema }), queryClient };
}
