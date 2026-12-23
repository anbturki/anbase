import type { Logger, LogLevel } from "@anbase/logger";
import type { Notice } from "postgres";

/** A server NOTICE as postgres.js parses it: field name to text. */
export type PostgresNotice = Notice;

export type PostgresNoticeHandler = (notice: PostgresNotice) => void;

/**
 * The fields logged by default: never `detail`, `where` or `internal_query`,
 * which can carry row data. `message` carries whatever a RAISE NOTICE
 * interpolates, user input included; a `toLogFields` of
 * `({ severity, code }) => ({ severity, code })` leaves it out.
 */
export const POSTGRES_NOTICE_LOG_FIELDS = [
  "severity",
  "code",
  "message",
] as const;

export type PostgresNoticeLogField =
  (typeof POSTGRES_NOTICE_LOG_FIELDS)[number];

export type PostgresNoticeLogOptions = {
  level?: LogLevel;
  /** Builds the log line's fields from a notice; name each field, never return the notice itself. */
  toLogFields?: (notice: PostgresNotice) => Record<string, unknown>;
  message?: string;
};

export const DEFAULT_POSTGRES_NOTICE_LOG = {
  level: "debug",
  message: "postgres notice",
} as const satisfies Required<Omit<PostgresNoticeLogOptions, "toLogFields">>;

/**
 * postgres.js prints every notice with console.log when no handler is set,
 * and its documented `onnotice: false` does not stop that (the check is a
 * truthiness test), so dropping takes a function.
 */
export const dropPostgresNotice: PostgresNoticeHandler = () => {};

export function pickPostgresNoticeFields(
  notice: PostgresNotice,
): Partial<Record<PostgresNoticeLogField, string>> {
  const fields: Partial<Record<PostgresNoticeLogField, string>> = {};
  for (const field of POSTGRES_NOTICE_LOG_FIELDS) {
    fields[field] = notice[field];
  }
  return fields;
}

export function logPostgresNotice(
  logger: Logger,
  options: PostgresNoticeLogOptions = {},
): PostgresNoticeHandler {
  const level = options.level ?? DEFAULT_POSTGRES_NOTICE_LOG.level;
  const message = options.message ?? DEFAULT_POSTGRES_NOTICE_LOG.message;
  const toLogFields = options.toLogFields ?? pickPostgresNoticeFields;
  return (notice) => {
    logger[level](toLogFields(notice), message);
  };
}
