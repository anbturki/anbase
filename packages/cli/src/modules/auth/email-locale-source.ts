import type { EmailLocale } from "./sets";

// English is each @anbase/email template's own default, so it writes nothing.
const LOCALE_DOCUMENT = {
  en: null,
  ar: { lang: "ar", dir: "rtl" },
} as const satisfies Record<EmailLocale, { lang: string; dir: string } | null>;

/** The messages constant @anbase/email exports for `locale`, e.g. SIGN_IN_EMAIL_MESSAGES_AR; null for English. */
export function localeMessages(
  prefix: string,
  locale: EmailLocale,
): string | null {
  if (LOCALE_DOCUMENT[locale] === null) return null;
  return `${prefix}_MESSAGES_${locale.toUpperCase()}`;
}

/** A template's `messages` and `locale` options for `locale`; empty for English. */
export function localeOptionLines(prefix: string, locale: EmailLocale): string {
  const document = LOCALE_DOCUMENT[locale];
  if (document === null) return "";
  return `  messages: ${localeMessages(prefix, locale)},
  locale: { lang: "${document.lang}", dir: "${document.dir}" },
`;
}

/** The names a template's file imports from @anbase/email. */
export function templateImportNames(
  prefix: string,
  locale: EmailLocale,
  template: string,
): string {
  const messages = localeMessages(prefix, locale);
  return messages === null ? template : `${messages}, ${template}`;
}
