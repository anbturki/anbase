import {
  MethodNotAllowedError,
  UnsupportedMediaTypeError,
} from "@anbase/errors";

// RFC 9110 §15.5.6: a 405 MUST carry Allow; §15.5.16: a 415 for a media
// type "can" carry Accept (Accept-Encoding covers a content coding instead).
export const ERROR_RESPONSE_HEADERS = {
  allow: "allow",
  accept: "accept",
} as const;

const LIST_SEPARATOR = ", ";

/** The response headers an error's own fields call for; empty for most errors. */
export function errorResponseHeaders(error: unknown): Record<string, string> {
  if (error instanceof MethodNotAllowedError && error.allowed?.length) {
    return {
      [ERROR_RESPONSE_HEADERS.allow]: error.allowed.join(LIST_SEPARATOR),
    };
  }
  if (error instanceof UnsupportedMediaTypeError && error.accepted?.length) {
    return {
      [ERROR_RESPONSE_HEADERS.accept]: error.accepted.join(LIST_SEPARATOR),
    };
  }
  return {};
}
