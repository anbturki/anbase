import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Answers,
  createCtx,
  createLogger,
  type ExecOptions,
  MANIFEST_PATH,
  run,
} from "@anbase/scaffold";
import { upgradeCommand } from "../../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../../src/discovery";
import { PRESETS } from "../../src/presets";
import { outcomeExit } from "../../src/results/command-io";

// A project in a temp dir whose drizzle-kit is faked: migrations, journal and
// snapshots are written the way drizzle-kit 0.31 writes them.

const DRIZZLE = "packages/db/drizzle";
const JOURNAL = `${DRIZZLE}/meta/_journal.json`;
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
export const API = PRESETS.api.modules;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function tags(dir: string): string[] {
  if (!existsSync(join(dir, JOURNAL))) return [];
  const journal: unknown = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8"));
  if (!isRecord(journal) || !Array.isArray(journal.entries)) return [];
  return journal.entries.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.tag === "string" ? [entry.tag] : [],
  );
}

export function migration(dir: string, tag: string): string {
  return readFileSync(join(dir, `${DRIZZLE}/${tag}.sql`), "utf8");
}

export function newestMigration(dir: string): string {
  return migration(dir, tags(dir).at(-1) ?? "");
}

function snapshotTables(
  dir: string,
  tag: string | undefined,
): Record<string, unknown> {
  if (tag === undefined) return {};
  const [prefix] = tag.split("_", 1);
  const path = join(dir, `${DRIZZLE}/meta/${prefix}_snapshot.json`);
  if (!existsSync(path)) return {};
  const snapshot: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(snapshot) || !isRecord(snapshot.tables)) return {};
  return snapshot.tables;
}

/** Appends a migration as drizzle-kit 0.31 does: journal entry, SQL file, and a snapshot of `tables`. */
function addMigration(
  dir: string,
  name: string,
  sql: string,
  tables: Record<string, unknown>,
): void {
  mkdirSync(join(dir, `${DRIZZLE}/meta`), { recursive: true });
  const existing = tags(dir);
  const prefix = String(existing.length).padStart(4, "0");
  const tag = `${prefix}_${name}`;
  const entries = [...existing, tag].map((t, idx) => ({ idx, tag: t }));
  writeFileSync(join(dir, JOURNAL), JSON.stringify({ entries }));
  writeFileSync(join(dir, `${DRIZZLE}/${tag}.sql`), sql);
  writeFileSync(
    join(dir, `${DRIZZLE}/meta/${prefix}_snapshot.json`),
    JSON.stringify({ tables }),
  );
}

/** A project's own db:generate for a new table. */
export function declareTable(dir: string, key: string): void {
  const tables = {
    ...snapshotTables(dir, tags(dir).at(-1)),
    [key]: { columns: {} },
  };
  addMigration(dir, "table", `CREATE TABLE ${key};`, tables);
}

/** A project's own db:generate after the table left the schema. */
export function dropTable(dir: string, key: string): void {
  const tables = { ...snapshotTables(dir, tags(dir).at(-1)) };
  delete tables[key];
  addMigration(dir, "drop", `DROP TABLE ${key};`, tables);
}

// `bun run db:generate --custom`: a custom migration's snapshot copies the
// previous one (drizzle-kit 0.31 preparePgMigrationSnapshot).
function fakeExec(dir: string) {
  return async (_cmd: string, args: readonly string[], _opts?: ExecOptions) => {
    if (args[1] !== "db:generate") return OK;
    const name = args.find((arg) => arg.startsWith("--name="))?.slice(7) ?? "";
    addMigration(
      dir,
      name,
      "-- Custom SQL migration file, put your code below! --",
      snapshotTables(dir, tags(dir).at(-1)),
    );
    return OK;
  };
}

export async function init(
  dir: string,
  answers: Record<string, Answers>,
  ids: readonly string[] = API,
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeExec(dir);
  await run(ctx, modulesByIds(ids), { answers });
}

export function upgrade(
  dir: string,
  answers: readonly string[],
  apply = true,
): Promise<number> {
  return upgradeCommand({
    moduleIds: [],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: fakeExec(dir),
  }).then(outcomeExit);
}

export function manifestText(dir: string): string {
  return readFileSync(join(dir, MANIFEST_PATH), "utf8");
}
