import type { EmailThemeOverrides } from "./theme";

export const EMAIL_DIRECTIONS = ["ltr", "rtl"] as const;

export type EmailDirection = (typeof EMAIL_DIRECTIONS)[number];

/** Written as `lang` and `dir` on the document and the message body. */
export interface EmailLocale {
  lang: string;
  dir: EmailDirection;
}

export const DEFAULT_EMAIL_LOCALE: EmailLocale = { lang: "en", dir: "ltr" };

/** The parts `SendEmailInput` takes as they are: `send({ to, ...rendered })`. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const EMAIL_COLOR_SCHEMES = ["light", "dark"] as const;

export type EmailColorScheme = (typeof EMAIL_COLOR_SCHEMES)[number];

export const EMAIL_COLOR_SCHEME = {
  light: "light",
  dark: "dark",
} as const satisfies Record<EmailColorScheme, EmailColorScheme>;

/** The `{name}` placeholders `EmailTextOptions.link` may use. */
export const EMAIL_TEXT_LINK_PLACEHOLDERS = ["label", "href"] as const;

/** The `{name}` placeholders `EmailTextOptions.code` may use. */
export const EMAIL_TEXT_CODE_PLACEHOLDERS = ["label", "code"] as const;

/** Wording of the plain-text part, for blocks that have no words of their own. */
export interface EmailTextOptions {
  /** A button: `{href}` is required, `{label}` optional (default: `{label}: {href}`). */
  link?: string;
  /** A code block with a label: `{code}` is required, `{label}` optional (default: `{label}\n{code}`). A code without a label is the code alone. */
  code?: string;
  /** A divider block (default: `---`). */
  divider?: string;
  /** Between blocks (default: a blank line, `\n\n`). */
  separator?: string;
}

/** How one render looks; an engine may ignore what it has no use for, such as `theme`. */
export interface RenderEmailOptions {
  locale?: EmailLocale;
  theme?: EmailThemeOverrides;
  /** URL schemes a button may link to (default: https and http). */
  linkProtocols?: readonly string[];
  /**
   * The color schemes the message declares (default: light and dark).
   * `["light"]` declares only light and leaves out the dark stylesheet;
   * `[]` declares none: no color-scheme metas and no stylesheet.
   */
  colorSchemes?: readonly EmailColorScheme[];
  /** Wording of the plain-text part, field by field over the defaults. */
  text?: EmailTextOptions;
}

/** One message kind, whatever renders it: this package's blocks, or a React Email adapter. */
export interface EmailTemplate<Props> {
  render(props: Props, options?: RenderEmailOptions): Promise<RenderedEmail>;
}

export const EMAIL_BLOCK_KINDS = [
  "heading",
  "paragraph",
  "code",
  "button",
  "note",
  "divider",
  "html",
] as const;

export type EmailBlockKind = (typeof EMAIL_BLOCK_KINDS)[number];

/**
 * A piece of a message, rendered to both the html and the text part. Every
 * string is text and is escaped, except `html` on the `html` block, which
 * must also say what the text part shows.
 */
export type EmailBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "code"; code: string; label?: string }
  | { kind: "button"; href: string; label: string }
  | { kind: "note"; text: string }
  | { kind: "divider" }
  | { kind: "html"; html: string; text: string };

export interface EmailContent {
  subject: string;
  /** The inbox preview line; hidden in the message itself. */
  preheader?: string;
  blocks: readonly EmailBlock[];
  /** Small print under the message card, e.g. why the recipient got it. */
  footer?: string;
}
