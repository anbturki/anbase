import Redact from "@pinojs/redact";

/**
 * A shallow backstop, not comprehensive redaction: `*` matches exactly one
 * level of nesting, so `*.token` catches `foo.token` but not
 * `foo.bar.token` - despite @pinojs/redact's own README calling this "any
 * level" (its own test suite says otherwise). Name the fields you actually
 * log rather than relying on deeper nesting being caught, and never let a
 * path string come from user input.
 */
export const REDACTED_PATHS = [
  "authorization",
  "cookie",
  "password",
  "secret",
  "token",
  "headers.authorization",
  "headers.cookie",
  "headers['set-cookie']",
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "*.password",
  "*.secret",
  "*.token",
  "*.apiKey",
  "*.api_key",
  "*.accessToken",
  "*.refreshToken",
  "*.privateKey",
] as const;

export const REDACTION_CENSOR = "[redacted]";

export type Redactor = (
  object: Record<string, unknown>,
) => Record<string, unknown>;

/**
 * The same engine and path syntax pino's Node build redacts with, for
 * builds that skip it: pino's browser build has no `redact`
 * (pino docs/redaction.md, pinojs/pino#670). Clones only redacted branches,
 * so the caller's object is never mutated.
 */
export function createRedactor(paths: readonly string[]): Redactor {
  const redact = Redact({
    paths: [...paths],
    censor: REDACTION_CENSOR,
    serialize: (value: Record<string, unknown>) => value,
  });
  return (object) => {
    const redacted = redact(object);
    // The typings allow a serialized string; fail closed rather than log it.
    return typeof redacted === "string" ? {} : redacted;
  };
}
