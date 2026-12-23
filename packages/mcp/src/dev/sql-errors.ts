import { BadRequestError } from "@anbase/errors";

/** Why a dev SQL call was refused or failed; stable, for an agent to branch on. */
export const DEV_SQL_ERROR_CODES = [
  "QUERY_REFUSED",
  "QUERY_FAILED",
  "UNSAFE_EXECUTOR",
] as const;
export type DevSqlErrorCode = (typeof DEV_SQL_ERROR_CODES)[number];
export const DEV_SQL_ERROR_CODE = {
  QUERY_REFUSED: "QUERY_REFUSED",
  QUERY_FAILED: "QUERY_FAILED",
  UNSAFE_EXECUTOR: "UNSAFE_EXECUTOR",
} as const satisfies { readonly [K in DevSqlErrorCode]: K };

const SQLSTATE = /^[0-9A-Z]{5}$/;

export function sqlError(
  code: DevSqlErrorCode,
  message: string,
): BadRequestError {
  return new BadRequestError(message, undefined, code);
}

/** The error's Postgres SQLSTATE, when it carries one. */
export function sqlState(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const { code } = error;
  return typeof code === "string" && SQLSTATE.test(code) ? code : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A database error as the caller sees it: `QUERY_FAILED` with its SQLSTATE and message. */
export function queryFailed(error: unknown): BadRequestError {
  const state = sqlState(error);
  const prefix = state === undefined ? "" : `SQLSTATE ${state}: `;
  return sqlError(
    DEV_SQL_ERROR_CODE.QUERY_FAILED,
    `${prefix}${messageOf(error)}`,
  );
}
