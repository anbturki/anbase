import {
  EmailBindingSendError,
  EmailRejectedError,
  EmailSendError,
  InvalidEmailConfigError,
  InvalidEmailMessageError,
} from "../errors";

// Server errors (5xx) can come after the provider accepted the message.
const SERVER_ERROR_FROM = 500;

/**
 * `send_email` binding codes that describe a message refused before it was
 * handed on (developers.cloudflare.com/email-service/api/send-emails/workers-api/,
 * "Error codes"). E_DELIVERY_FAILED, E_INTERNAL_SERVER_ERROR and any code
 * not listed here leave the outcome unknown.
 */
export const EMAIL_BINDING_REFUSED_CODES = [
  "E_VALIDATION_ERROR",
  "E_FIELD_MISSING",
  "E_TOO_MANY_RECIPIENTS",
  "E_TOO_MANY_ATTACHMENTS",
  "E_SENDER_NOT_VERIFIED",
  "E_RECIPIENT_NOT_ALLOWED",
  "E_RECIPIENT_SUPPRESSED",
  "E_SENDER_DOMAIN_NOT_AVAILABLE",
  "E_CONTENT_TOO_LARGE",
  "E_RATE_LIMIT_EXCEEDED",
  "E_DAILY_LIMIT_EXCEEDED",
  "E_HEADER_NOT_ALLOWED",
  "E_HEADER_USE_API_FIELD",
  "E_HEADER_VALUE_INVALID",
  "E_HEADER_VALUE_TOO_LONG",
  "E_HEADER_NAME_INVALID",
  "E_HEADERS_TOO_LARGE",
  "E_HEADERS_TOO_MANY",
] as const;

export type EmailBindingRefusedCode =
  (typeof EMAIL_BINDING_REFUSED_CODES)[number];

function isRefusedCode(code: string | undefined): boolean {
  return EMAIL_BINDING_REFUSED_CODES.some((refused) => refused === code);
}

/**
 * The adapters' errors that prove no message went out: a request the
 * provider refused, a recipient it did not accept, a binding code from
 * `EMAIL_BINDING_REFUSED_CODES`, or a config refused before sending. A
 * timeout, a 5xx, a network error or any other binding code may follow
 * delivery, so they are not.
 */
export function provesNothingWasSent(error: unknown): boolean {
  if (error instanceof EmailSendError) return error.status < SERVER_ERROR_FROM;
  if (error instanceof EmailBindingSendError) return isRefusedCode(error.code);
  return (
    error instanceof EmailRejectedError ||
    error instanceof InvalidEmailConfigError ||
    error instanceof InvalidEmailMessageError
  );
}
