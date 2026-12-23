import type { AnswerSpecs } from "../../answers";
import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import { EMAIL_TEXT_REQUIRED, type EmailTextField } from "./email-text-source";
import {
  EMAIL_DELIVERIES,
  EMAIL_LINK_MODE,
  EMAIL_LINK_MODES,
  EMAIL_LOCALES,
} from "./sets";

// The auth module version these answers arrived in; fixed, whatever the
// module's version is now.
const EMAIL_SIGN_IN_ANSWERS_SINCE = "0.12.0";

// Any character but a double quote, a backslash or a line break; `\n`
// spells a line break.
const WORDING_CHAR = '(?:[^"\\\\\\r\\n]|\\\\n)';

/** Empty, or wording that keeps the field's placeholder. */
export function emailTextPattern(field: EmailTextField): RegExp {
  const placeholder = EMAIL_TEXT_REQUIRED[field].replace(/[{}]/g, "\\$&");
  return new RegExp(`^(?:${WORDING_CHAR}*${placeholder}${WORDING_CHAR}*)?$`);
}

export function emailTextFormat(field: EmailTextField): string {
  return `empty, or wording that keeps ${EMAIL_TEXT_REQUIRED[field]}, with \\n for a line break and no double quote or other backslash`;
}

export const EMAIL_SIGN_IN_ANSWER_SPECS: AnswerSpecs = {
  emailDelivery: {
    kind: "choice",
    values: EMAIL_DELIVERIES,
    description: `separate: one message per email method; combined: one message carrying the code and the sign-in button, from one request, which needs methods emailCode and emailLink (default: ${AUTH_DEFAULTS.emailDelivery}).`,
    default: AUTH_DEFAULTS.emailDelivery,
  },
  emailLinkMode: {
    kind: "choice",
    values: EMAIL_LINK_MODES,
    description: `confirm: the emailed sign-in link opens a page with a Continue button, so a mail scanner that opens the link does not spend it; direct: the link signs in on the first GET. Takes effect with client.sameOriginApiProxy (default: ${AUTH_DEFAULTS.emailLinkMode}).`,
    default: AUTH_DEFAULTS.emailLinkMode,
    // Earlier projects spent the token on the first GET; they keep that
    // until they choose confirm.
    recordedBefore: {
      version: EMAIL_SIGN_IN_ANSWERS_SINCE,
      value: EMAIL_LINK_MODE.direct,
    },
  },
  emailExpiresInSeconds: {
    kind: "integer",
    ...AUTH_LIMITS.emailExpiresInSeconds,
    description: `How long an emailed sign-in code and link stay valid, in seconds (default: ${AUTH_DEFAULTS.emailExpiresInSeconds}, better-auth's own).`,
    default: AUTH_DEFAULTS.emailExpiresInSeconds,
  },
  emailLocale: {
    kind: "choice",
    values: EMAIL_LOCALES,
    description: `The language of the organization invitation email and, with emailDelivery=combined, of the sign-in message: en, or ar (right to left). The i18n module records no default locale, so this is set on its own (default: ${AUTH_DEFAULTS.emailLocale}).`,
    default: AUTH_DEFAULTS.emailLocale,
  },
  codeLength: {
    kind: "integer",
    ...AUTH_LIMITS.codeLength,
    description: `Digits in an emailed sign-in code: better-auth's emailOTP otpLength, and the client's emailCode.length, so the code input has one box per digit (default: ${AUTH_DEFAULTS.codeLength}).`,
    default: AUTH_DEFAULTS.codeLength,
  },
  emailCodeInSubject: {
    kind: "boolean",
    description: `With emailDelivery=combined, puts the code in the subject line so it shows in notifications (default: ${AUTH_DEFAULTS.emailCodeInSubject}).`,
    default: AUTH_DEFAULTS.emailCodeInSubject,
  },
  emailTextLink: {
    kind: "text",
    pattern: emailTextPattern("link"),
    format: emailTextFormat("link"),
    description: `The plain-text part's line for a button in the sign-in (emailDelivery=combined) and invitation emails, in the emailLocale's language: {href} is the URL, {label} the button's text, \\n a line break, e.g. {label}:\\n{href} (default: empty, @anbase/email's own {label}: {href}).`,
    default: AUTH_DEFAULTS.emailTextLink,
  },
  emailTextCode: {
    kind: "text",
    pattern: emailTextPattern("code"),
    format: emailTextFormat("code"),
    description: `The plain-text part's lines for the sign-in code (emailDelivery=combined), in the emailLocale's language: {code} is the code, {label} its label, \\n a line break (default: empty, @anbase/email's own {label}\\n{code}).`,
    default: AUTH_DEFAULTS.emailTextCode,
  },
  emailDarkMode: {
    kind: "boolean",
    description: `The sign-in and invitation emails carry a prefers-color-scheme dark palette next to the light one; false emits light only, for a mail client or company style guide that never shows dark mode (default: ${AUTH_DEFAULTS.emailDarkMode}).`,
    default: AUTH_DEFAULTS.emailDarkMode,
  },
};
