import type { DEFAULT_POSTGRES_NOTICE_LOG } from "@anbase/db";
import { isLogLevel, LOG_LEVELS, type LogLevel } from "@anbase/logger/levels";
import type { AnswerSpecs } from "../../answers";

// The CLI never loads @anbase/db (it would pull drizzle-orm and postgres in),
// so the default is typed against the package's own and fails to compile if
// that one changes.
const PACKAGE_NOTICE_LOG_LEVEL: (typeof DEFAULT_POSTGRES_NOTICE_LOG)["level"] =
  "debug";

export const NOTICE_DEFAULTS = {
  noticeLogLevel: PACKAGE_NOTICE_LOG_LEVEL,
} as const satisfies { noticeLogLevel: LogLevel };

export const noticeAnswerSpecs: AnswerSpecs = {
  noticeLogLevel: {
    kind: "choice",
    values: LOG_LEVELS,
    description: `Level the generated client logs Postgres NOTICE messages at, as their severity, code and message only; silent drops them (default: ${NOTICE_DEFAULTS.noticeLogLevel}).`,
    default: NOTICE_DEFAULTS.noticeLogLevel,
  },
};

// Answers come back untyped from the manifest, so the level is checked here too.
export function resolveNoticeLogLevel(
  answers: Readonly<Record<string, unknown>>,
): LogLevel {
  const level = answers.noticeLogLevel ?? NOTICE_DEFAULTS.noticeLogLevel;
  if (typeof level !== "string" || !isLogLevel(level)) {
    throw new Error(
      `db: noticeLogLevel must be one of ${LOG_LEVELS.join(", ")}, not ${String(level)}.`,
    );
  }
  return level;
}
