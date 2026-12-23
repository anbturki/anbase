import type { KeyFormat } from "./port";

/**
 * - `unparseable`: the text is not the format, so it has no keys to edit.
 * - `invalid-path`: the format cannot hold that path (an env key is one segment).
 * - `edit-failed`: the format's library refused the edit.
 * - `unparseable-result`: the edited text no longer parses.
 * - `unexpected-result`: the edited text parses to other keys than the edit meant.
 */
export const KEY_EDIT_FAILURES = [
  "unparseable",
  "invalid-path",
  "edit-failed",
  "unparseable-result",
  "unexpected-result",
] as const;
export type KeyEditFailure = (typeof KEY_EDIT_FAILURES)[number];
export const KEY_EDIT_FAILURE = {
  unparseable: "unparseable",
  "invalid-path": "invalid-path",
  "edit-failed": "edit-failed",
  "unparseable-result": "unparseable-result",
  "unexpected-result": "unexpected-result",
} as const satisfies Record<KeyEditFailure, KeyEditFailure>;

/** "yaml document", or "document" when a merge of parsed trees refused. */
function documentName(format: KeyFormat | undefined): string {
  return format ? `${format} document` : "document";
}

const MESSAGES: Record<KeyEditFailure, (document: string) => string> = {
  unparseable: (document) =>
    `The ${document} does not parse, so its keys cannot be edited.`,
  "invalid-path": (document) =>
    `The ${document} cannot hold that key path (a nested env key, an array index past the end or not a whole number, or __proto__, constructor or prototype).`,
  "edit-failed": (document) => `The ${document} edit could not be made.`,
  "unparseable-result": (document) =>
    `The ${document} edit produced text that does not parse; nothing was written.`,
  "unexpected-result": (document) =>
    `The ${document} edit produced other keys than intended; nothing was written.`,
};

/**
 * An edit refused before any text is returned; the caller's text is
 * untouched. `format` is unset when a merge of parsed trees refused it.
 */
export class KeyEditError extends Error {
  constructor(
    readonly format: KeyFormat | undefined,
    readonly failure: KeyEditFailure,
    options?: { cause?: unknown },
  ) {
    super(MESSAGES[failure](documentName(format)), options);
    this.name = "KeyEditError";
  }
}
