import { readMigrationFiles } from "drizzle-orm/migrator";
import type { Sql } from "postgres";

export interface PendingMigrationsOptions {
  client: Sql;
  migrationsFolder: string;
  migrationsSchema?: string;
  migrationsTable?: string;
}

const DEFAULT_MIGRATIONS_SCHEMA = "drizzle";
const DEFAULT_MIGRATIONS_TABLE = "__drizzle_migrations";

function quoteQualifiedName(schema: string, table: string): string {
  const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
  return `${quote(schema)}.${quote(table)}`;
}

async function ledgerTableExists(
  client: Sql,
  schema: string,
  table: string,
): Promise<boolean> {
  const qualifiedName = quoteQualifiedName(schema, table);
  const rows = await client<{ tableExists: boolean }[]>`
    select to_regclass(${qualifiedName}) is not null as "tableExists"
  `;
  return rows[0]?.tableExists === true;
}

async function fetchLastAppliedCreatedAt(
  client: Sql,
  schema: string,
  table: string,
): Promise<number | undefined> {
  const rows = await client<{ createdAt: string }[]>`
    select created_at as "createdAt"
    from ${client(schema)}.${client(table)}
    order by created_at desc
    limit 1
  `;
  const createdAt = rows[0]?.createdAt;
  return createdAt === undefined ? undefined : Number(createdAt);
}

/**
 * A file is pending iff its `folderMillis` is strictly greater than the
 * ledger's single most recent `created_at` - drizzle's own rule
 * (`PgDialect.migrate`, drizzle-orm/pg-core/dialect.js), reimplemented here
 * because drizzle exposes no read-only equivalent of it.
 */
export function countPendingMigrations(
  options: PendingMigrationsOptions,
): () => Promise<number> {
  const schema = options.migrationsSchema ?? DEFAULT_MIGRATIONS_SCHEMA;
  const table = options.migrationsTable ?? DEFAULT_MIGRATIONS_TABLE;

  return async () => {
    const migrations = readMigrationFiles({
      migrationsFolder: options.migrationsFolder,
    });

    const tableExists = await ledgerTableExists(options.client, schema, table);
    if (!tableExists) return migrations.length;

    const lastAppliedAt = await fetchLastAppliedCreatedAt(
      options.client,
      schema,
      table,
    );
    if (lastAppliedAt === undefined) return migrations.length;

    return migrations.filter(
      (migration) => migration.folderMillis > lastAppliedAt,
    ).length;
  };
}
