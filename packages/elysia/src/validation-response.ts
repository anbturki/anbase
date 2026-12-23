import {
  makeUnprocessable,
  toErrorBody,
  type ValidationIssue,
} from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import type {
  Context,
  InvalidFileType as ElysiaInvalidFileType,
  ValidationError as ElysiaValidationError,
} from "elysia";
import {
  clientCodeFor,
  FILE_TYPE_VALIDATION,
  type ValidationStatusTable,
  validationStatusFor,
} from "./validation-status";

const SERVER_ERROR_MIN_STATUS = 500;

// Elysia names the field `body.<key>` (compose.ts, `fileType(c.body.<key>, ..., 'body.<key>')`).
const BODY_PROPERTY_PREFIX = "body.";
const ROOT_PATH = "";

function issuesFromValidation(error: ElysiaValidationError): ValidationIssue[] {
  return error.all.map((issue) => ({
    path: issue.path,
    message: issue.summary ?? issue.message,
  }));
}

// Elysia's `summary` can quote the failing value ("... but found: 42"); the
// raw `message` states only the expectation, so it is the one safe to log.
function issuesWithoutValues(error: ElysiaValidationError): ValidationIssue[] {
  return error.all.map((issue) => ({
    path: issue.path,
    message: issue.message,
  }));
}

// Outside a body key the property defaults to the uploaded file's own name,
// which is the client's text, so it is never echoed as a path.
function fileTypePath(property: string): string {
  if (!property.startsWith(BODY_PROPERTY_PREFIX)) return ROOT_PATH;
  const key = property.slice(BODY_PROPERTY_PREFIX.length);
  return `/${key.split(".").join("/")}`;
}

/** The one issue a `t.File({ type })` mismatch reports: where, and the types the schema takes. */
export function fileTypeIssues(
  error: ElysiaInvalidFileType,
): ValidationIssue[] {
  const expected = [error.expected].flat().join(", ");
  return [
    {
      path: fileTypePath(error.property),
      message: `Expected a file of type ${expected}`,
    },
  ];
}

/** A validation failure: what the response may show, and what the log may hold. */
export interface ValidationFailure {
  readonly type: string;
  readonly issues: ValidationIssue[];
  readonly loggedIssues: ValidationIssue[];
  readonly error: Error;
}

export function validationFailure(
  error: ElysiaValidationError,
): ValidationFailure {
  return {
    type: error.type,
    issues: issuesFromValidation(error),
    loggedIssues: issuesWithoutValues(error),
    error,
  };
}

export function fileTypeFailure(
  error: ElysiaInvalidFileType,
): ValidationFailure {
  const issues = fileTypeIssues(error);
  return { type: FILE_TYPE_VALIDATION, issues, loggedIssues: issues, error };
}

/**
 * Answers a validation failure from the status table: below 500 the body
 * carries the issues; at 500 and above it is the generic body, and the
 * issues go to the log.
 */
export function validationResponder(
  statusTable: ValidationStatusTable,
  logger: Logger,
) {
  return (
    failure: ValidationFailure,
    requestId: string,
    set: Context["set"],
  ) => {
    const status = validationStatusFor(statusTable, failure.type);
    set.status = status;
    if (status < SERVER_ERROR_MIN_STATUS) {
      const unprocessable = makeUnprocessable({
        issues: failure.issues,
        code: clientCodeFor(status),
      });
      return toErrorBody(unprocessable, requestId);
    }
    logger.error(
      {
        requestId,
        validationType: failure.type,
        issues: failure.loggedIssues,
      },
      "validation failed on a server-side value",
    );
    return toErrorBody(failure.error, requestId);
  };
}
