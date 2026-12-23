import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import { emailTextFormat, emailTextPattern } from "./email-sign-in-answers";
import {
  type EmailTextField,
  type EmailTextWording,
  wordingOf,
} from "./email-text-source";
import { AUTH_METHOD, type EnabledMethods } from "./methods";
import { choice, flag, integer } from "./security";
import {
  EMAIL_DELIVERIES,
  EMAIL_DELIVERY,
  EMAIL_LINK_MODE,
  EMAIL_LINK_MODES,
  EMAIL_LOCALES,
  type EmailDelivery,
  type EmailLinkMode,
  type EmailLocale,
} from "./sets";

export interface EmailSignInAnswers {
  emailDelivery?: string;
  emailLinkMode?: string;
  emailExpiresInSeconds?: number;
  emailCodeInSubject?: boolean;
  emailDarkMode?: boolean;
  emailTextLink?: string;
  emailTextCode?: string;
  emailLocale?: string;
  codeLength?: number;
}

export interface EmailSignInPlan {
  readonly delivery: EmailDelivery;
  readonly linkMode: EmailLinkMode;
  readonly expiresInSeconds: number;
  readonly codeInSubject: boolean;
  readonly darkMode: boolean;
  readonly text: EmailTextWording;
  readonly locale: EmailLocale;
  readonly codeLength: number;
}

function delivery(answers: EmailSignInAnswers, methods: EnabledMethods) {
  const value = choice(
    "emailDelivery",
    EMAIL_DELIVERIES,
    answers.emailDelivery,
    AUTH_DEFAULTS.emailDelivery,
  );
  const both =
    methods.has(AUTH_METHOD.emailCode) && methods.has(AUTH_METHOD.emailLink);
  if (value === EMAIL_DELIVERY.combined && !both) {
    throw new Error(
      `auth: emailDelivery=combined sends the code and the link in one message, so methods must include ${AUTH_METHOD.emailCode} and ${AUTH_METHOD.emailLink}.`,
    );
  }
  return value;
}

function wording(
  key: string,
  field: EmailTextField,
  value: unknown,
  fallback: string,
): string {
  if (value === undefined) return wordingOf(fallback);
  if (typeof value !== "string" || !emailTextPattern(field).test(value)) {
    throw new Error(
      `auth: ${key} must be ${emailTextFormat(field)}, not ${String(value)}.`,
    );
  }
  return wordingOf(value);
}

/** How sign-in codes and links are emailed, checked as every other answer is. */
export function resolveEmailSignIn(
  answers: EmailSignInAnswers,
  methods: EnabledMethods,
): EmailSignInPlan {
  return {
    delivery: delivery(answers, methods),
    linkMode: choice(
      "emailLinkMode",
      EMAIL_LINK_MODES,
      answers.emailLinkMode,
      AUTH_DEFAULTS.emailLinkMode,
    ),
    expiresInSeconds: integer(
      "emailExpiresInSeconds",
      answers.emailExpiresInSeconds,
      AUTH_DEFAULTS.emailExpiresInSeconds,
      AUTH_LIMITS.emailExpiresInSeconds,
    ),
    codeInSubject: flag(
      "emailCodeInSubject",
      answers.emailCodeInSubject,
      AUTH_DEFAULTS.emailCodeInSubject,
    ),
    darkMode: flag(
      "emailDarkMode",
      answers.emailDarkMode,
      AUTH_DEFAULTS.emailDarkMode,
    ),
    text: {
      link: wording(
        "emailTextLink",
        "link",
        answers.emailTextLink,
        AUTH_DEFAULTS.emailTextLink,
      ),
      code: wording(
        "emailTextCode",
        "code",
        answers.emailTextCode,
        AUTH_DEFAULTS.emailTextCode,
      ),
    },
    locale: choice(
      "emailLocale",
      EMAIL_LOCALES,
      answers.emailLocale,
      AUTH_DEFAULTS.emailLocale,
    ),
    codeLength: integer(
      "codeLength",
      answers.codeLength,
      AUTH_DEFAULTS.codeLength,
      AUTH_LIMITS.codeLength,
    ),
  };
}

/** Written only when the answer moves it from better-auth's own default. */
export function codeLengthLine(codeLength: number, indent: string): string {
  if (codeLength === AUTH_DEFAULTS.codeLength) return "";
  return `${indent}otpLength: ${codeLength},\n`;
}

export function isCombined(plan: EmailSignInPlan): boolean {
  return plan.delivery === EMAIL_DELIVERY.combined;
}

export function confirmsLinks(plan: EmailSignInPlan): boolean {
  return plan.linkMode === EMAIL_LINK_MODE.confirm;
}

/** Separate messages keep better-auth's own expiry unless the answer moves it. */
export function writesExpiry(plan: EmailSignInPlan): boolean {
  const moved = plan.expiresInSeconds !== AUTH_DEFAULTS.emailExpiresInSeconds;
  return isCombined(plan) || moved;
}
