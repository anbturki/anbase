import { type ErrorCode, STATUS_FOR_CODE } from "./codes";

export type ValidationIssue = {
  path: string;
  message: string;
};

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type ErrorDetail = Readonly<Record<string, JsonValue>>;

/**
 * Base for every error a service throws on purpose. Anything else caught at
 * the boundary is unclassified and never has its message (or detail)
 * repeated back - see `toErrorBody`.
 */
export class AppError extends Error {
  readonly code: ErrorCode | (string & {});
  readonly status: number;
  readonly detail: ErrorDetail | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    detail?: ErrorDetail,
    codeOverride?: string,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = codeOverride ?? code;
    this.status = STATUS_FOR_CODE[code];
    this.detail = detail;
  }
}

export class BadRequestError extends AppError {
  constructor(
    message = "The request could not be understood.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("bad_request", message, detail, code);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(
    message = "Authentication is required.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("unauthenticated", message, detail, code);
  }
}

export class PaymentRequiredError extends AppError {
  constructor(
    message = "Payment is required to continue.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("payment_required", message, detail, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "This action is not permitted.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("forbidden", message, detail, code);
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = "The requested resource was not found.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("not_found", message, detail, code);
  }
}

export class MethodNotAllowedError extends AppError {
  readonly allowed: readonly string[] | undefined;

  constructor(
    allowed?: readonly string[],
    message = "This method is not allowed for the requested resource.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("method_not_allowed", message, detail, code);
    this.allowed = allowed;
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "The request conflicts with the current state.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("conflict", message, detail, code);
  }
}

export class ContentTooLargeError extends AppError {
  constructor(
    message = "The request content is too large.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("content_too_large", message, detail, code);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  /** The media types the target accepts, for the `Accept` response header (RFC 9110 §15.5.16). */
  readonly accepted: readonly string[] | undefined;

  constructor(
    accepted?: readonly string[],
    message = "The request content is in an unsupported format.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("unsupported_media_type", message, detail, code);
    this.accepted = accepted;
  }
}

export class UnprocessableError extends AppError {
  readonly issues: readonly ValidationIssue[];

  constructor(
    issues: readonly ValidationIssue[],
    message = "Validation failed.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("unprocessable", message, detail, code);
    this.issues = issues;
  }
}

export class RateLimitedError extends AppError {
  readonly retryAfterMs: number | undefined;

  constructor(
    retryAfterMs?: number,
    message = "Too many requests.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("rate_limited", message, detail, code);
    this.retryAfterMs = retryAfterMs;
  }
}

export class ProviderFailureError extends AppError {
  constructor(
    message = "An upstream provider failed.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("provider_failure", message, detail, code);
  }
}

export class NotImplementedError extends AppError {
  constructor(
    message = "This feature is not implemented yet.",
    detail?: ErrorDetail,
    code?: string,
  ) {
    super("not_implemented", message, detail, code);
  }
}
