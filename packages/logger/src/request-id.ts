import type { Logger } from "pino";

export const REQUEST_ID_HEADER = "x-request-id";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

export function isAdoptableRequestId(value: string | null): value is string {
  return value !== null && REQUEST_ID_PATTERN.test(value);
}

export type ResolveRequestIdOptions = {
  generate?: () => string;
};

/** A client-supplied id is constrained before adoption, never trusted as-is. */
export function resolveRequestId(
  supplied: string | null,
  options?: ResolveRequestIdOptions,
): string {
  if (isAdoptableRequestId(supplied)) {
    return supplied;
  }
  return options?.generate ? options.generate() : crypto.randomUUID();
}

export function withRequestId(logger: Logger, requestId: string): Logger {
  return logger.child({ requestId });
}
