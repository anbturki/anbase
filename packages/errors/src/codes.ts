export const ERROR_CODES = [
  "bad_request",
  "unauthenticated",
  "payment_required",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "content_too_large",
  "unsupported_media_type",
  "unprocessable",
  "rate_limited",
  "provider_failure",
  "not_implemented",
  "internal",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const STATUS_FOR_CODE: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthenticated: 401,
  payment_required: 402,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  content_too_large: 413,
  unsupported_media_type: 415,
  unprocessable: 422,
  rate_limited: 429,
  provider_failure: 502,
  not_implemented: 501,
  internal: 500,
};
