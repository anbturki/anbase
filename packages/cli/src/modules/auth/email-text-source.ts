/**
 * The plain-text part's wording, as @anbase/email's `text` option takes it:
 * `link` for a button, `code` for a labelled code. Empty keeps the
 * package's own (`{label}: {href}`, `{label}\n{code}`).
 */
export interface EmailTextWording {
  readonly link: string;
  readonly code: string;
}

/** Every field at @anbase/email's default. */
export const DEFAULT_EMAIL_TEXT: EmailTextWording = { link: "", code: "" };

export const EMAIL_TEXT_FIELDS = ["link", "code"] as const;
export type EmailTextField = (typeof EMAIL_TEXT_FIELDS)[number];

/** The placeholder each field must keep, as @anbase/email requires. */
export const EMAIL_TEXT_REQUIRED = {
  link: "{href}",
  code: "{code}",
} as const satisfies Record<EmailTextField, string>;

/** An answer writes a line break as the two characters `\n`. */
const ANSWER_LINE_BREAK = "\\n";
const LINE_BREAK = "\n";

/** The wording an answer spells: `\n` becomes a line break. */
export function wordingOf(answer: string): string {
  return answer.replaceAll(ANSWER_LINE_BREAK, LINE_BREAK);
}

function setFields(
  text: EmailTextWording,
  fields: readonly EmailTextField[],
): EmailTextField[] {
  return fields.filter((field) => text[field] !== "");
}

/**
 * The `text` option of a template's options object, one field per line so
 * biome keeps it as written; empty when every field keeps the default.
 */
export function textOptionLines(
  text: EmailTextWording,
  indent: string,
  fields: readonly EmailTextField[] = EMAIL_TEXT_FIELDS,
): string {
  const set = setFields(text, fields);
  if (!set.length) return "";
  const lines = set.map(
    (field) => `${indent}  ${field}: ${JSON.stringify(text[field])},\n`,
  );
  return `${indent}text: {\n${lines.join("")}${indent}},\n`;
}

/** Whether the options object carries a `text` option for these fields. */
export function hasTextOption(
  text: EmailTextWording,
  fields: readonly EmailTextField[] = EMAIL_TEXT_FIELDS,
): boolean {
  return setFields(text, fields).length > 0;
}

const STRING_LITERAL = '"(?:[^"\\\\]|\\\\.)*"';

function fieldIn(content: string, field: EmailTextField): string {
  const found = new RegExp(`^ +${field}: (${STRING_LITERAL}),$`, "m").exec(
    content,
  )?.[1];
  if (found === undefined) return "";
  const value: unknown = JSON.parse(found);
  return typeof value === "string" ? value : "";
}

/** The wording a generated file was rendered with; empty fields where it has none. */
export function textWordingIn(content: string): EmailTextWording {
  if (!content.includes("text: {")) return DEFAULT_EMAIL_TEXT;
  return { link: fieldIn(content, "link"), code: fieldIn(content, "code") };
}
