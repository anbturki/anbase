import { type Ctx, type ProjectView, read } from "@anbase/scaffold";
import { DB_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";

export const MIGRATIONS_DIR = "drizzle";
export const MIGRATIONS_PATH = `${DB_DIR}/${MIGRATIONS_DIR}`;

// drizzle-kit 0.31 writeResult(): the journal and `<out>/<tag>.sql`, where
// the tag ends in `_<name>` under every --prefix mode.
export const JOURNAL_PATH = `${MIGRATIONS_PATH}/meta/_journal.json`;

// What drizzle-kit 0.31 writeResult() puts in a `--custom` migration.
const CUSTOM_PLACEHOLDER =
  "-- Custom SQL migration file, put your code below! --";

// drizzle-orm's migrator splits every migration file on this marker (migrator.js).
export const STATEMENT_BREAKPOINT = "\n--> statement-breakpoint\n";

export function migrationPath(tag: string): string {
  return `${MIGRATIONS_PATH}/${tag}.sql`;
}

/**
 * How many statements of migration `tag` quote none of `names`: schema
 * changes the project had pending when a module ran db:generate.
 */
export async function foreignStatementCount(
  project: ProjectView,
  tag: string,
  names: readonly string[],
): Promise<number> {
  const quoted = names.filter((name) => name !== "").map((name) => `"${name}"`);
  const sql = await project.read(migrationPath(tag));
  const statements = sql
    .split(STATEMENT_BREAKPOINT.trim())
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");
  const foreign = statements.filter(
    (statement) => !quoted.some((name) => statement.includes(name)),
  );
  return foreign.length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function tagsOf(journal: unknown): string[] {
  if (!isRecord(journal) || !Array.isArray(journal.entries)) return [];
  const tags: string[] = [];
  for (const entry of journal.entries) {
    if (isRecord(entry) && typeof entry.tag === "string") tags.push(entry.tag);
  }
  return tags;
}

/** The migration tags drizzle-kit's journal lists, oldest first. */
export async function journalTags(ctx: ProjectView): Promise<string[]> {
  if (!(await ctx.exists(JOURNAL_PATH))) return [];
  return tagsOf(JSON.parse(await ctx.read(JOURNAL_PATH)));
}

// drizzle-kit 0.31 writes `meta/<tag prefix>_snapshot.json` next to each
// migration (bin.cjs writeResult), and diffs the next generate against the
// newest one, so the last journal entry's snapshot is the schema as migrated.
function snapshotPath(tag: string): string {
  const [prefix] = tag.split("_", 1);
  return `${MIGRATIONS_PATH}/meta/${prefix}_snapshot.json`;
}

/** The snapshot drizzle-kit wrote with migration `tag`, parsed; null when there is none. */
export async function snapshotAt(
  project: ProjectView,
  tag: string | undefined,
): Promise<unknown> {
  if (tag === undefined) return null;
  const path = snapshotPath(tag);
  if (!(await project.exists(path))) return null;
  return JSON.parse(await project.read(path));
}

/**
 * drizzle-kit's newest snapshot, parsed; null while there is none. Like
 * drizzle-kit, which diffs against the last `*_snapshot.json` in `meta`
 * (bin.cjs:8135-8136 prepareOutFolder, 19861-19868 preparePrevSnapshot), a
 * migration whose snapshot is missing falls back to the one before it.
 */
export async function newestSnapshot(
  project: ProjectView,
  tags: readonly string[],
): Promise<unknown> {
  for (const tag of [...tags].reverse()) {
    const snapshot = await snapshotAt(project, tag);
    if (snapshot !== null) return snapshot;
  }
  return null;
}

// drizzle-kit keys a table by its schema, "public" when it names none.
export const DEFAULT_PG_SCHEMA = "public";

/** The tables a snapshot holds, keyed `<schema>.<table>`; null for a missing snapshot. */
export function tablesOf(snapshot: unknown): Record<string, unknown> | null {
  if (!isRecord(snapshot) || !isRecord(snapshot.tables)) return null;
  return snapshot.tables;
}

/** The tables drizzle-kit's newest snapshot holds, keyed `<schema>.<table>`. */
export async function snapshotTables(
  project: ProjectView,
  tags: readonly string[],
): Promise<Record<string, unknown>> {
  return tablesOf(await newestSnapshot(project, tags)) ?? {};
}

export interface RecordedMigration<T> {
  readonly tag: string;
  /** Position in the journal, so two kinds of migration can be ordered. */
  readonly index: number;
  readonly state: T;
}

/**
 * The newest migration named `name` whose first line `parse` accepts. A file
 * anbase did not write (or one edited past recognition) is skipped.
 */
export async function newestRecorded<T>(
  ctx: ProjectView,
  tags: readonly string[],
  name: string,
  parse: (sql: string) => T | null,
): Promise<RecordedMigration<T> | null> {
  const suffix = `_${name}`;
  for (let index = tags.length - 1; index >= 0; index--) {
    const tag = tags[index];
    if (tag === undefined || !tag.endsWith(suffix)) continue;
    const path = migrationPath(tag);
    if (!(await ctx.exists(path))) continue;
    const state = parse(await ctx.read(path));
    if (state !== null) return { tag, index, state };
  }
  return null;
}

export interface GenerateMigrationOptions {
  /** The module asking, for error messages. */
  readonly module: string;
  readonly name: string;
  /** The env var drizzle.config.ts reads, and a value that satisfies it. */
  readonly configEnv: Readonly<Record<string, string>>;
}

async function generate(
  ctx: Ctx,
  options: GenerateMigrationOptions,
  custom: boolean,
): Promise<string[]> {
  const before = new Set(await journalTags(ctx));
  const args = ["run", "db:generate"];
  if (custom) args.push("--custom");
  args.push(`--name=${options.name}`);
  await ctx.exec("bun", args, {
    cwd: ctx.resolve(DB_DIR),
    env: { ...options.configEnv },
  });
  return (await journalTags(ctx)).filter((tag) => !before.has(tag));
}

/**
 * Runs `db:generate` for the project's pending schema changes. Returns the
 * new tag, or null when drizzle-kit found nothing to migrate.
 */
export async function generateSchemaMigration(
  ctx: Ctx,
  options: GenerateMigrationOptions,
): Promise<string | null> {
  const created = await generate(ctx, options, false);
  if (created.length > 1) {
    throw new Error(
      `${options.module}: expected db:generate to add at most one migration to ${JOURNAL_PATH}, found ${created.length}.`,
    );
  }
  return created[0] ?? null;
}

/**
 * The journal's last migration when it is a `name` custom migration still
 * holding drizzle-kit's placeholder: one a failed run created and never
 * filled. Read past the ledger, so filling it records a plain write.
 */
async function unfilledCustom(
  ctx: Ctx,
  name: string,
): Promise<string | undefined> {
  const tag = (await journalTags(ctx)).at(-1);
  if (tag === undefined || !tag.endsWith(`_${name}`)) return undefined;
  const file = ctx.resolve(migrationPath(tag));
  if (!(await ctx.exists(migrationPath(tag)))) return undefined;
  if ((await read(file)) !== CUSTOM_PLACEHOLDER) return undefined;
  return tag;
}

async function createdCustom(
  ctx: Ctx,
  options: GenerateMigrationOptions,
): Promise<string> {
  const created = await generate(ctx, options, true);
  const [tag] = created;
  if (created.length !== 1 || tag === undefined) {
    throw new Error(
      `${options.module}: expected db:generate --custom to add one migration to ${JOURNAL_PATH}, found ${created.length}.`,
    );
  }
  return tag;
}

/**
 * Has drizzle-kit create an empty custom migration and fills in only that new
 * file, so an existing (possibly applied) migration is never edited. An empty
 * one a failed run left last in the journal is filled instead of adding a
 * second: drizzle-kit's journal and snapshots are never edited.
 */
export async function writeCustomMigration(
  ctx: Ctx,
  options: GenerateMigrationOptions & { readonly sql: string },
): Promise<string> {
  const unfilled = await unfilledCustom(ctx, options.name);
  if (unfilled !== undefined) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MIGRATION_REVIEW,
      `${options.module}: filling ${migrationPath(unfilled)}, the empty migration an earlier run left. If db:migrate ran since, it is recorded as applied and this SQL will not run: generate a new custom migration with it instead.`,
    );
  }
  const tag = unfilled ?? (await createdCustom(ctx, options));
  const path = migrationPath(tag);
  await ctx.write(path, options.sql, { overwrite: true });
  return path;
}
