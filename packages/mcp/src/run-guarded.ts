import { AppError } from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { fail, ok, UNEXPECTED_FAILURE } from "./result";

const CLIENT_SAFE_STATUS_CEILING = 500;

/** How a guarded call ended: produced a value, refused with a client-safe error, or failed unexpectedly. */
export const GUARDED_OUTCOMES = ["ok", "refused", "failed"] as const;
export type GuardedOutcome = (typeof GUARDED_OUTCOMES)[number];
export const GUARDED_OUTCOME = {
  ok: "ok",
  refused: "refused",
  failed: "failed",
} as const satisfies Record<GuardedOutcome, GuardedOutcome>;

export interface GuardedCall {
  result: CallToolResult;
  outcome: GuardedOutcome;
  /** The error code the caller sees; absent on `ok`. */
  code?: string;
}

/** An `AppError` below 500 is client-safe by construction: its message may reach the caller. */
export function clientSafeError(error: unknown): AppError | undefined {
  if (!(error instanceof AppError)) return undefined;
  if (error.status >= CLIENT_SAFE_STATUS_CEILING) return undefined;
  return error;
}

/** `runGuarded` with how the call ended, for callers that report or meter outcomes. */
export async function guardedCall(
  authorize: () => void | Promise<void>,
  produce: () => Promise<unknown> | unknown,
  logger: Logger,
  present: (value: unknown) => CallToolResult = ok,
): Promise<GuardedCall> {
  try {
    await authorize();
    return { result: present(await produce()), outcome: GUARDED_OUTCOME.ok };
  } catch (error) {
    const safe = clientSafeError(error);
    if (safe !== undefined) {
      return {
        result: fail(safe.message, safe.code),
        outcome: GUARDED_OUTCOME.refused,
        code: safe.code,
      };
    }
    logger.error({ err: error }, "mcp tool failed");
    return {
      result: fail(UNEXPECTED_FAILURE.message, UNEXPECTED_FAILURE.code),
      outcome: GUARDED_OUTCOME.failed,
      code: UNEXPECTED_FAILURE.code,
    };
  }
}

/**
 * Runs `authorize` then `produce`, in that order, and never lets an internal
 * error's message reach the AI caller: only an `AppError` with a status below
 * 500 (a client-safe error, by construction) is passed through as-is. Every
 * failure names its code. `present` turns the produced value into the result.
 */
export async function runGuarded(
  authorize: () => void | Promise<void>,
  produce: () => Promise<unknown> | unknown,
  logger: Logger,
  present: (value: unknown) => CallToolResult = ok,
): Promise<CallToolResult> {
  const call = await guardedCall(authorize, produce, logger, present);
  return call.result;
}
