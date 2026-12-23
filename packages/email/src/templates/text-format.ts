import { InvalidEmailConfigError } from "../errors";
import {
  EMAIL_TEXT_CODE_PLACEHOLDERS,
  EMAIL_TEXT_LINK_PLACEHOLDERS,
  type EmailTextOptions,
} from "./email-template";

export type EmailTextFormat = Readonly<Required<EmailTextOptions>>;

export const EMAIL_TEXT_DEFAULTS: EmailTextFormat = {
  link: "{label}: {href}",
  code: "{label}\n{code}",
  divider: "---",
  separator: "\n\n",
};

function placeholderPattern(names: readonly string[]): RegExp {
  return new RegExp(`\\{(${names.join("|")})\\}`, "g");
}

const LINK_PLACEHOLDER = placeholderPattern(EMAIL_TEXT_LINK_PLACEHOLDERS);
const CODE_PLACEHOLDER = placeholderPattern(EMAIL_TEXT_CODE_PLACEHOLDERS);

function requirePlaceholder(field: string, format: string, name: string): void {
  const placeholder = `{${name}}`;
  if (format.includes(placeholder)) return;
  throw new InvalidEmailConfigError(
    `email render: text.${field} must keep ${placeholder}, or the text part loses it`,
  );
}

/** `over` laid on `base` field by field; an `undefined` field keeps `base`'s. */
export function mergeTextOptions(
  base: EmailTextOptions = {},
  over: EmailTextOptions = {},
): EmailTextOptions {
  return {
    link: over.link ?? base.link,
    code: over.code ?? base.code,
    divider: over.divider ?? base.divider,
    separator: over.separator ?? base.separator,
  };
}

/** The defaults with `options` laid over them, field by field. */
export function resolveTextFormat(
  options: EmailTextOptions = {},
): EmailTextFormat {
  const defaults = EMAIL_TEXT_DEFAULTS;
  const resolved: EmailTextFormat = {
    link: options.link ?? defaults.link,
    code: options.code ?? defaults.code,
    divider: options.divider ?? defaults.divider,
    separator: options.separator ?? defaults.separator,
  };
  requirePlaceholder("link", resolved.link, "href");
  requirePlaceholder("code", resolved.code, "code");
  return resolved;
}

// One pass, so a value holding a placeholder is never replaced a second time.
function fill(
  format: string,
  pattern: RegExp,
  values: Readonly<Record<string, string>>,
): string {
  return format.replace(
    pattern,
    (match, name: string) => values[name] ?? match,
  );
}

export function linkText(format: string, label: string, href: string): string {
  return fill(format, LINK_PLACEHOLDER, { label, href });
}

export function codeText(format: string, label: string, code: string): string {
  return fill(format, CODE_PLACEHOLDER, { label, code });
}
