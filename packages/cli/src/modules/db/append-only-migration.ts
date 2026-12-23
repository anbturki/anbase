import { CTX_TARGET, type Ctx, type ProjectView } from "@anbase/scaffold";
import { quoteIdent } from "./app-role-sql";
import { targetKey } from "./append-only-answers";
import {
  type AppendOnlyState,
  appendOnlyHeader,
  parseAppendOnlyHeader,
} from "./append-only-header";
import {
  type AppendOnlyOperation,
  REVOCABLE_OPERATIONS,
  REVOCABLE_PRIVILEGES,
} from "./append-only-operations";
import {
  checkNotAuditTable,
  checkNotRateLimitTable,
  refuseChangedAllowed,
  refuseDropped,
  refuseUnmigrated,
} from "./append-only-refusals";
import {
  type AppendOnlyTarget,
  appendOnlyGuard,
  appendOnlyTableRef,
  blocks,
} from "./append-only-sql";
import {
  journalTags,
  MIGRATIONS_PATH,
  newestRecorded,
  type RecordedMigration,
  STATEMENT_BREAKPOINT,
  snapshotAt,
  snapshotTables,
  tablesOf,
  writeCustomMigration,
} from "./migrations";

export const APPEND_ONLY_MIGRATION_NAME = "append_only_tables";

const APPEND_ONLY_REASON = "the table is append-only";

function revokedPrivileges(target: AppendOnlyTarget): string[] {
  return REVOCABLE_OPERATIONS.filter((operation) =>
    blocks(target, operation),
  ).map((operation) => REVOCABLE_PRIVILEGES[operation]);
}

/**
 * Revokes the rights db's grants give the app role on every table, less the
 * operations a table allows; empty while the role is off.
 */
export function appendOnlyRevokes(
  targets: readonly AppendOnlyTarget[],
  role: string,
): string[] {
  if (role === "") return [];
  return targets.flatMap((target) => {
    const privileges = revokedPrivileges(target);
    if (!privileges.length) return [];
    return [
      `REVOKE ${privileges.join(", ")} ON TABLE ${appendOnlyTableRef(target)} FROM ${quoteIdent(role)};`,
    ];
  });
}

/**
 * The listed tables drizzle-kit's newest snapshot still holds: a REVOKE on
 * a table a later migration dropped or renamed would fail db:migrate.
 */
export async function migratedTargets(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
): Promise<AppendOnlyTarget[]> {
  const tables = await snapshotTables(project, await journalTags(project));
  return targets.filter((target) => targetKey(target) in tables);
}

/**
 * The keys the newest append-only migration guarded whose table no later
 * snapshot lost: dropping a table drops its triggers, so a table dropped and
 * created again needs them again.
 */
async function stillGuarded(
  project: ProjectView,
  tags: readonly string[],
  newest: RecordedMigration<AppendOnlyState> | null,
): Promise<string[]> {
  if (newest === null) return [];
  const since: Record<string, unknown>[] = [];
  for (const tag of tags.slice(newest.index)) {
    const tables = tablesOf(await snapshotAt(project, tag));
    if (tables !== null) since.push(tables);
  }
  return newest.state.tables.filter((key) =>
    since.every((tables) => key in tables),
  );
}

function nextState(guarded: readonly AppendOnlyTarget[]): AppendOnlyState {
  const allowed: Record<string, readonly AppendOnlyOperation[]> = {};
  for (const target of guarded) {
    if (target.allowed?.length) allowed[targetKey(target)] = target.allowed;
  }
  const tables = guarded.map(targetKey).sort();
  if (!Object.keys(allowed).length) return { tables };
  return { tables, allowed };
}

interface AppendOnlyDelta {
  readonly statements: string[];
  /** What a new migration would record: the tables left guarded. */
  readonly state: AppendOnlyState;
}

async function appendOnlyDelta(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
  role: string,
): Promise<AppendOnlyDelta> {
  checkNotAuditTable(project, targets);
  checkNotRateLimitTable(project, targets);
  const tags = await journalTags(project);
  const newest = await newestRecorded(
    project,
    tags,
    APPEND_ONLY_MIGRATION_NAME,
    parseAppendOnlyHeader,
  );
  const tables = await snapshotTables(project, tags);
  const guarded = await stillGuarded(project, tags, newest);
  const wanted = new Set(targets.map(targetKey));
  refuseDropped(guarded.filter((key) => !wanted.has(key) && key in tables));
  refuseChangedAllowed(
    targets.filter((target) => guarded.includes(targetKey(target))),
    newest?.state.allowed ?? {},
  );
  const recorded = newest?.state.tables ?? [];
  const unguarded = targets.filter(
    (target) => !guarded.includes(targetKey(target)),
  );
  // A listed table that was guarded and then dropped has nothing to guard
  // until a migration creates it again.
  const added = unguarded.filter((target) => targetKey(target) in tables);
  const gone = unguarded.map(targetKey).filter((key) => !(key in tables));
  refuseUnmigrated(gone.filter((key) => !recorded.includes(key)));
  const statements: string[] = [];
  for (const target of added) {
    statements.push(...appendOnlyGuard(target, APPEND_ONLY_REASON));
    statements.push(...appendOnlyRevokes([target], role));
  }
  const kept = targets.filter((target) => guarded.includes(targetKey(target)));
  return { statements, state: nextState([...kept, ...added]) };
}

/**
 * The statements a new append-only migration would hold: the triggers, and
 * the role's revokes, for each listed table not guarded now. Throws, without
 * writing anything, on a guarded table leaving the list while it still
 * exists, one no migration creates, or the audit or rate-limit module's table.
 */
export async function pendingAppendOnlyStatements(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
  role: string,
): Promise<string[]> {
  return (await appendOnlyDelta(project, targets, role)).statements;
}

export async function planAppendOnlyMigration(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
  role: string,
): Promise<string[]> {
  const statements = await pendingAppendOnlyStatements(project, targets, role);
  if (!statements.length) return [];
  return [
    `writes a migration for the append-only tables (${statements.length} statements) to ${MIGRATIONS_PATH}`,
  ];
}

export interface AppendOnlyMigrationOptions {
  readonly targets: readonly AppendOnlyTarget[];
  readonly role: string;
  /** The env var drizzle.config.ts reads, and a value that satisfies it. */
  readonly configEnv: Readonly<Record<string, string>>;
}

/** Adds a custom migration guarding the tables no earlier one guards; never edits one. */
export async function syncAppendOnlyMigration(
  ctx: Ctx,
  options: AppendOnlyMigrationOptions,
): Promise<void> {
  // A render records exec instead of running it, so drizzle-kit never creates
  // the file; `anbase upgrade` runs this on the project after it writes.
  if (ctx.target === CTX_TARGET.render) return;
  const { statements, state } = await appendOnlyDelta(
    ctx,
    options.targets,
    options.role,
  );
  if (!statements.length) return;
  const path = await writeCustomMigration(ctx, {
    module: "db",
    name: APPEND_ONLY_MIGRATION_NAME,
    configEnv: options.configEnv,
    sql: `${appendOnlyHeader(state)}\n${statements.join(STATEMENT_BREAKPOINT)}\n`,
  });
  ctx.log.info(
    `db: wrote the append-only triggers to ${path}; apply it with bun run db:migrate.`,
  );
}
