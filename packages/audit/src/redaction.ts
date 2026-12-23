/**
 * The leaf key names of `@anbase/logger`'s `REDACTED_PATHS`, copied so this
 * package stays independent of the logger. Matched case-insensitively at any
 * depth of the metadata, not only one level as pino's paths are.
 */
export const DEFAULT_AUDIT_REDACT_KEYS = [
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "secret",
  "token",
  "apiKey",
  "api_key",
  "accessToken",
  "refreshToken",
  "privateKey",
] as const;

export const DEFAULT_AUDIT_REDACTION_CENSOR = "[redacted]";
