import type { AppError, ErrorDetail, ValidationIssue } from "./app-error";
import {
  RateLimitedError,
  UnprocessableError,
  UnsupportedMediaTypeError,
} from "./app-error";

type StandardAppErrorClass<E extends AppError> = new (
  message?: string,
  detail?: ErrorDetail,
  code?: string,
) => E;

export type ThrowAppErrorOptions = {
  message?: string;
  detail?: ErrorDetail;
  code?: string;
};

/** Options-object factory so overriding only `code` doesn't need positional `undefined` placeholders. */
export function makeAppError<E extends AppError>(
  ErrorClass: StandardAppErrorClass<E>,
  options: ThrowAppErrorOptions = {},
): E {
  return new ErrorClass(options.message, options.detail, options.code);
}

export function throwAppError<E extends AppError>(
  ErrorClass: StandardAppErrorClass<E>,
  options: ThrowAppErrorOptions = {},
): never {
  throw makeAppError(ErrorClass, options);
}

export type ThrowUnprocessableOptions = ThrowAppErrorOptions & {
  issues: readonly ValidationIssue[];
};

export function makeUnprocessable(
  options: ThrowUnprocessableOptions,
): UnprocessableError {
  return new UnprocessableError(
    options.issues,
    options.message,
    options.detail,
    options.code,
  );
}

export function throwUnprocessable(options: ThrowUnprocessableOptions): never {
  throw makeUnprocessable(options);
}

export type ThrowRateLimitedOptions = ThrowAppErrorOptions & {
  retryAfterMs?: number;
};

export function makeRateLimited(
  options: ThrowRateLimitedOptions = {},
): RateLimitedError {
  return new RateLimitedError(
    options.retryAfterMs,
    options.message,
    options.detail,
    options.code,
  );
}

export function throwRateLimited(options: ThrowRateLimitedOptions = {}): never {
  throw makeRateLimited(options);
}

export type ThrowUnsupportedMediaTypeOptions = ThrowAppErrorOptions & {
  accepted?: readonly string[];
};

export function makeUnsupportedMediaType(
  options: ThrowUnsupportedMediaTypeOptions = {},
): UnsupportedMediaTypeError {
  return new UnsupportedMediaTypeError(
    options.accepted,
    options.message,
    options.detail,
    options.code,
  );
}

export function throwUnsupportedMediaType(
  options: ThrowUnsupportedMediaTypeOptions = {},
): never {
  throw makeUnsupportedMediaType(options);
}
