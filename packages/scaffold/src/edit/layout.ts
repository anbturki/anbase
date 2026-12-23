import { EOL, type Eol, type KeyLayout } from "./port";

/** What every adapter writes when neither the caller nor the document decides. */
export const DEFAULT_KEY_LAYOUT = {
  indent: "  ",
  eol: EOL.lf,
  lineWidth: 0,
} as const satisfies Required<KeyLayout>;

/** One indentation level written as a tab. */
export const TAB_INDENT = "\t";
const SPACES = /^ +$/;

/** YAML indents with spaces only: a tab, or anything else, is refused. */
export function isYamlIndent(indent: string): boolean {
  return SPACES.test(indent);
}

/** Splits text into lines, CRLF or LF. */
export const LINE_BREAK = /\r?\n/;
/** Every line break, to rewrite them all. */
export const LINE_BREAKS = /\r?\n/g;

/** `layout.eol`, else the line ending `text` already uses, else LF. */
export function eolOf(text: string, layout: KeyLayout): Eol {
  if (layout.eol) return layout.eol;
  if (text.includes(EOL.crlf)) return EOL.crlf;
  return DEFAULT_KEY_LAYOUT.eol;
}

/** `text` with every line break written as `layout.eol`; unchanged when it sets none. */
export function withEol(text: string, layout: KeyLayout): string {
  if (!layout.eol) return text;
  return text.replace(LINE_BREAKS, layout.eol);
}

/**
 * `text` with each line's leading run of `from` units written as as many
 * `to` units; whatever follows the run, a partial unit included, stays.
 */
export function reindented(text: string, from: string, to: string): string {
  if (from === to || from === "") return text;
  const lines = text.split(EOL.lf).map((line) => {
    let depth = 0;
    while (line.startsWith(from, depth * from.length)) depth++;
    return `${to.repeat(depth)}${line.slice(depth * from.length)}`;
  });
  return lines.join(EOL.lf);
}

/** `override`'s fields where set, `defaults`' otherwise. */
export function mergeLayout(
  defaults: KeyLayout,
  override: KeyLayout = {},
): KeyLayout {
  return {
    indent: override.indent ?? defaults.indent,
    eol: override.eol ?? defaults.eol,
    lineWidth: override.lineWidth ?? defaults.lineWidth,
  };
}
