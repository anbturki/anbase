import {
  AppError,
  type ErrorDetail,
  RateLimitedError,
  UnprocessableError,
  type ValidationIssue,
} from "./app-error";
import type { ErrorCode } from "./codes";

export type ErrorBody = {
  code: ErrorCode | (string & {});
  message: string;
  requestId: string;
  issues: readonly ValidationIssue[] | undefined;
  retryAfterMs: number | undefined;
  detail: ErrorDetail | undefined;
};

const INTERNAL_MESSAGE = "Something went wrong.";

/**
 * The one seam between a caught error and a wire response. An `AppError`
 * carries its own code and a message meant to be read by a caller; anything
 * else is unclassified and collapses to a generic `internal` body so an
 * accidental exception message (a stack frame, a driver error, a secret)
 * never reaches the wire.
 */
export function toErrorBody(error: unknown, requestId: string): ErrorBody {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      requestId,
      issues: error instanceof UnprocessableError ? error.issues : undefined,
      retryAfterMs:
        error instanceof RateLimitedError ? error.retryAfterMs : undefined,
      detail: error.detail,
    };
  }
  return {
    code: "internal",
    message: INTERNAL_MESSAGE,
    requestId,
    issues: undefined,
    retryAfterMs: undefined,
    detail: undefined,
  };
}

export function statusFor(error: unknown): number {
  return error instanceof AppError ? error.status : 500;
}
