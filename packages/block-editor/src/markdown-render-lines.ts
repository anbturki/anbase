const LINE_BREAK = "\n";
const LEADING_WHITESPACE = /^[ \t]+/;
const ORDERED_MARKER = /^(\d{1,9})([.)])(?=[ \t]|$)/;
const DELIMITER_ROW_CHARACTERS = /^[-:|][-:| \t]*$/;
const DASH = "-";
const HEADING_CLOSING_SEQUENCE = /(^|[ \t])(#+[ \t]*)$/;

// CommonMark 0.31.2 section 4.2 (ATX heading), 5.2 (bullet list marker) and
// 4.3 (a setext `=` underline on the line after text).
const MARKER_LINE_STARTS: readonly RegExp[] = [
  /^#{1,6}(?=[ \t]|$)/,
  /^[-+](?=[ \t]|$)/,
  /^=+[ \t]*$/,
];

// A line of only `-`, `:`, `|` and spaces with a dash in it is a thematic
// break (4.1), a setext `-` underline (4.3) or a GFM table delimiter row.
function isDelimiterLike(line: string): boolean {
  return DELIMITER_ROW_CHARACTERS.test(line) && line.includes(DASH);
}

function startsBlock(line: string): boolean {
  return (
    isDelimiterLike(line) ||
    MARKER_LINE_STARTS.some((pattern) => pattern.test(line))
  );
}

// Leading spaces are dropped rather than kept: a paragraph line strips up to
// three anyway (4.8), four or a tab open an indented code block (4.4), and the
// parser decodes no entity that could carry one through.
function escapeLineStart(line: string): string {
  const text = line.replace(LEADING_WHITESPACE, "");
  if (ORDERED_MARKER.test(text)) return text.replace(ORDERED_MARKER, "$1\\$2");
  if (startsBlock(text)) return `\\${text}`;
  return text;
}

// The start-of-line half of prosemirror-markdown's `esc(str, startOfLine)`
// (src/to_markdown.ts), widened to every block marked's grammar opens.
export function escapeBlockStarts(markdown: string): string {
  return markdown.split(LINE_BREAK).map(escapeLineStart).join(LINE_BREAK);
}

// 4.2: a trailing `#` run after a space (or alone) is a closing sequence the
// parser strips from the heading text.
export function escapeHeadingText(markdown: string): string {
  return markdown.replace(HEADING_CLOSING_SEQUENCE, "$1\\$2");
}
