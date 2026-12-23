import {
  AUTH_LOCALE_MESSAGES,
  AUTH_MESSAGES_EN,
  type AuthMessages,
} from "./messages";

export const DEFAULT_AUTH_LOCALE = "en";

/** Message overrides by language tag; each is layered over that language's bundled set. */
export type AuthLocaleMessages = Readonly<
  Record<string, Partial<AuthMessages>>
>;

const SUBTAG_SEPARATOR = "-";

// Language tags compare case-insensitively (RFC 5646 section 2.1.1).
function forTag(
  sets: AuthLocaleMessages,
  tag: string,
): Partial<AuthMessages> | undefined {
  const wanted = tag.toLowerCase();
  const match = Object.entries(sets).find(
    ([key]) => key.toLowerCase() === wanted,
  );
  return match?.[1];
}

function layers(sets: AuthLocaleMessages, locale: string) {
  const primary = locale.split(SUBTAG_SEPARATOR)[0] ?? locale;
  return [forTag(sets, primary), forTag(sets, locale)];
}

/**
 * The message set for a language tag: English, then the bundled set of its
 * primary language and of the tag itself (`ar-SA` finds `ar`), then
 * `overrides` for the language and the tag, key by key.
 */
export function messagesForLocale(
  locale: string,
  overrides: AuthLocaleMessages = {},
): AuthMessages {
  const ordered = [
    ...layers(AUTH_LOCALE_MESSAGES, locale),
    ...layers(overrides, locale),
  ];
  let messages: AuthMessages = AUTH_MESSAGES_EN;
  for (const layer of ordered) messages = { ...messages, ...layer };
  return messages;
}
