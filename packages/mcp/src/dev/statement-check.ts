import { DEV_SQL_ERROR_CODE, sqlError } from "./sql-errors";

/** First keywords of a statement that only reads. */
export const DEV_READ_KEYWORDS = [
  "select",
  "with",
  "table",
  "values",
  "explain",
  "show",
] as const;

/** Read keywords whose statement can be wrapped as a subquery, so a row limit applies before rows are fetched. */
export const DEV_ROW_SOURCE_KEYWORDS = [
  "select",
  "with",
  "table",
  "values",
] as const;

/**
 * Functions refused by name before anything is sent. An entry ending in `*`
 * refuses every name that starts with it (`dblink*` covers `dblink_exec`).
 *
 * The role switch only covers privileges Postgres checks when a query
 * starts (EXECUTE on a function); these cover what it cannot:
 * - `set_config`, which can reset the role mid-query (`role` to `none`),
 *   after which a function that checks its privilege while it runs
 *   (replication slots) runs as the login role;
 * - functions that act outside the transaction: replication slots and
 *   origins, WAL, other sessions, session advisory locks, statistics resets,
 *   server files;
 * - functions that run SQL held in a string, or read a relation named by
 *   one (`ts_stat`, `ts_rewrite`, the `*_to_xml` family, `dblink*`), where
 *   any name, a refused one included, can be built by concatenation.
 */
export const DEV_REFUSED_FUNCTIONS = [
  "set_config",
  "pg_terminate_backend",
  "pg_cancel_backend",
  "pg_reload_conf",
  "pg_rotate_logfile",
  "pg_promote",
  "pg_switch_wal",
  "pg_create_restore_point",
  "pg_backup_start",
  "pg_backup_stop",
  "pg_start_backup",
  "pg_stop_backup",
  "pg_wal_replay*",
  "pg_log_backend_memory_contexts",
  "pg_create_physical_replication_slot",
  "pg_create_logical_replication_slot",
  "pg_drop_replication_slot",
  "pg_copy_physical_replication_slot",
  "pg_copy_logical_replication_slot",
  "pg_replication_slot_advance",
  "pg_logical_*",
  "pg_replication_origin*",
  "pg_import_system_collations",
  "pg_read_file",
  "pg_read_binary_file",
  "pg_stat_file",
  "pg_file_*",
  "pg_ls_*",
  "pg_stat_reset*",
  "pg_stat_statements_reset",
  "pg_advisory_lock*",
  "pg_try_advisory_lock*",
  "lo_import",
  "lo_export",
  "dblink*",
  "query_to_xml*",
  "table_to_xml*",
  "schema_to_xml*",
  "database_to_xml*",
  "cursor_to_xml*",
  "ts_stat",
  "ts_rewrite",
] as const;

/**
 * Catalog relations that hold credentials: role password hashes, foreign
 * server and subscription connection strings. `pg_read_all_data` reads every
 * table, these included, so they are refused by name.
 */
export const DEV_REFUSED_RELATIONS = [
  "pg_authid",
  "pg_shadow",
  "pg_user_mapping",
  "pg_user_mappings",
  "pg_subscription",
] as const;

export interface StatementCheckOptions {
  /** Relation names refused anywhere in the text. Default: `DEV_REFUSED_RELATIONS`. */
  refusedRelations?: readonly string[];
  /** Function names refused anywhere in the text. Default: `DEV_REFUSED_FUNCTIONS`. */
  refusedFunctions?: readonly string[];
  /** First keywords let through. Default: `DEV_READ_KEYWORDS`. */
  readKeywords?: readonly string[];
}

const LEADING_SPACE = /^(?:\s+|--[^\n]*(?:\n|$)|\()+/;
const COMMENT_OPEN = "/*";
const COMMENT_CLOSE = "*/";
const FIRST_WORD = /^[a-z]+/;
// A Unicode-escape identifier or string (U&"\0070g_...") could spell a refused name.
const UNICODE_ESCAPE = /\bu&["']/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** The end of the block comment opening at `start`; Postgres nests them. -1 when it never closes. */
function commentEnd(text: string, start: number): number {
  let depth = 0;
  let at = start;
  while (at < text.length) {
    if (text.startsWith(COMMENT_OPEN, at)) {
      depth += 1;
      at += COMMENT_OPEN.length;
    } else if (text.startsWith(COMMENT_CLOSE, at)) {
      depth -= 1;
      at += COMMENT_CLOSE.length;
      if (depth === 0) return at;
    } else {
      at += 1;
    }
  }
  return -1;
}

/** `text` without the whitespace, comments and opening parentheses before its first word. */
function withoutLeadingNoise(text: string): string {
  let rest = text;
  for (;;) {
    rest = rest.replace(LEADING_SPACE, "");
    if (!rest.startsWith(COMMENT_OPEN)) return rest;
    const end = commentEnd(rest, 0);
    if (end === -1) return "";
    rest = rest.slice(end);
  }
}

/** The statement's first keyword, lower case, after comments and parentheses. */
export function firstKeyword(text: string): string | undefined {
  return FIRST_WORD.exec(withoutLeadingNoise(text.toLowerCase()))?.[0];
}

function refused(message: string) {
  return sqlError(DEV_SQL_ERROR_CODE.QUERY_REFUSED, message);
}

const PREFIX_MARK = "*";

function namePattern(name: string): RegExp {
  const prefix = name.endsWith(PREFIX_MARK);
  const stem = prefix ? name.slice(0, -PREFIX_MARK.length) : name;
  const literal = stem.toLowerCase().replace(REGEX_SPECIAL, "\\$&");
  const rest = prefix ? "\\w*" : "";
  return new RegExp(`\\b${literal}${rest}\\b`);
}

/** Throws a `QUERY_REFUSED` error unless `text` starts with a read keyword and names no refused function. */
export function assertReadStatement(
  text: string,
  options: StatementCheckOptions = {},
): void {
  const readKeywords = (options.readKeywords ?? DEV_READ_KEYWORDS).map((word) =>
    word.toLowerCase(),
  );
  const keyword = firstKeyword(text);
  if (keyword === undefined || !readKeywords.includes(keyword)) {
    throw refused(
      `Only statements that read are run: they start with ${readKeywords.join(", ")}, not ${keyword ?? "nothing"}.`,
    );
  }
  const lowered = text.toLowerCase();
  if (UNICODE_ESCAPE.test(lowered)) {
    throw refused("Unicode-escape identifiers and strings (U&) are not run.");
  }
  const refusedFunctions = options.refusedFunctions ?? DEV_REFUSED_FUNCTIONS;
  const named = refusedFunctions.find((name) =>
    namePattern(name).test(lowered),
  );
  if (named !== undefined) {
    throw refused(
      `${named} is not run: it can change the session's role, act outside the transaction, or run SQL held in a string.`,
    );
  }
  const refusedRelations = options.refusedRelations ?? DEV_REFUSED_RELATIONS;
  const relation = refusedRelations.find((name) =>
    namePattern(name).test(lowered),
  );
  if (relation !== undefined) {
    throw refused(`${relation} is not read: it holds credentials.`);
  }
}
