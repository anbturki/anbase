import {
  AppError,
  BadRequestError,
  NotFoundError,
  statusFor,
  toErrorBody,
} from "@anbase/errors";
import {
  type Logger,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from "@anbase/logger";
import {
  Elysia,
  InvalidFileType as ElysiaInvalidFileType,
  NotFoundError as ElysiaNotFoundError,
  ParseError as ElysiaParseError,
  ValidationError as ElysiaValidationError,
} from "elysia";
import { errorResponseHeaders } from "./error-headers";
import { contextOf } from "./request-context";
import { seedOf } from "./seed";
import {
  fileTypeFailure,
  validationFailure,
  validationResponder,
} from "./validation-response";
import {
  resolveValidationStatusTable,
  type ValidationStatusTable,
} from "./validation-status";

const SERVER_ERROR_MIN_STATUS = 500;

export type ErrorResolver = (error: Error) => AppError | undefined;

export type ErrorPluginOptions = {
  /**
   * Tried after the built-in Elysia/AppError mappings, before the
   * unclassified fallback. Returning `undefined` leaves the error
   * unclassified, so a caller that passes nothing sees identical behavior
   * to today - the package stays free of any dependency on whatever error
   * type the caller wants to map.
   */
  resolve?: ErrorResolver;
  /**
   * HTTP status per Elysia validation type, merged over
   * `DEFAULT_VALIDATION_STATUS`. Below 500 the response carries `issues`;
   * 500 and above returns the generic internal body and logs the issues.
   * A `t.File` type mismatch answers with `fileType`, which follows `body` unless set.
   */
  validationStatus?: Partial<ValidationStatusTable>;
};

/**
 * Maps an app-thrown `AppError`, one of Elysia's own routing or parsing
 * failures, a caller-supplied `resolve`, or anything unclassified
 * onto the shared `@anbase/errors` taxonomy, so every path through this
 * service produces the same wire shape.
 */
function resolveError(
  error: Error,
  resolve: ErrorResolver | undefined,
): unknown {
  if (error instanceof AppError) return error;
  if (error instanceof ElysiaNotFoundError) return new NotFoundError();
  if (error instanceof ElysiaParseError) {
    return new BadRequestError("The request body could not be parsed.");
  }
  return resolve?.(error) ?? error;
}

/**
 * The one `onError` seam. A status of 500 or above is logged with the real
 * error; the response body never repeats it - see `toErrorBody`. A
 * validation failure takes its status from the validation-status table, so a
 * handler returning the wrong shape (`response`) is a logged server error,
 * never a 422 that echoes the internal shape back to the caller.
 *
 * Two instances built from the same `logger` but different `resolve`
 * functions must not silently collapse into one - Elysia dedupes plugins by
 * `name` + `seed`, so `resolve` and `validationStatus` (when given) fold into
 * the seed alongside the logger. Only matters for two sibling `.use()` calls
 * on the *same* instance, and even then Elysia's onError takes the first
 * handler that returns a defined value - this handler always does - so a
 * second sibling's options are unreachable regardless. Route it through
 * separate `.group()`s (its own instance each) when more than one `resolve`
 * is genuinely needed at once, as with Better Auth vs. Stripe vs. a driver.
 */
export function errorPlugin(logger: Logger, options: ErrorPluginOptions = {}) {
  const statusTable = resolveValidationStatusTable(options.validationStatus);
  const seed = [logger, options.resolve, options.validationStatus]
    .filter((dependency) => dependency !== undefined)
    .map(seedOf)
    .join(":");

  const respond = validationResponder(statusTable, logger);

  return new Elysia({ name: "anbase-error", seed }).onError(
    { as: "global" },
    ({ error, request, set }) => {
      const requestId =
        contextOf(request)?.requestId ??
        resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
      if (error instanceof ElysiaValidationError) {
        return respond(validationFailure(error), requestId, set);
      }
      if (error instanceof ElysiaInvalidFileType) {
        return respond(fileTypeFailure(error), requestId, set);
      }
      const resolved = resolveError(error as Error, options.resolve);
      const status = statusFor(resolved);
      set.status = status;
      Object.assign(set.headers, errorResponseHeaders(resolved));
      if (status >= SERVER_ERROR_MIN_STATUS) {
        logger.error({ err: error, requestId }, "unhandled error");
      }
      return toErrorBody(resolved, requestId);
    },
  );
}
