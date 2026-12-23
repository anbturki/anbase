export const STRIKE = "~";
export const ASTERISK = "*";
const INTRAWORD_DELIMITER = "_";
export const EMPHASIS_DELIMITERS = [
  ASTERISK,
  INTRAWORD_DELIMITER,
  STRIKE,
] as const;
export type EmphasisDelimiter = (typeof EMPHASIS_DELIMITERS)[number];
const WHITESPACE = /\s/;
const PUNCTUATION = /[\p{P}\p{S}]/u;
// marked's GFM emphasis rules do not count `~` as punctuation around `*`
// and `_`; CommonMark (streamdown's remark) does.
const PUNCTUATION_BUT_STRIKE = /(?!~)[\p{P}\p{S}]/u;
const PUNCTUATION_SETS = [PUNCTUATION, PUNCTUATION_BUT_STRIKE] as const;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;
// Every place marked's inline `text` rule ends a run of plain text and tries
// the other inline rules, each of which may read on to the paragraph's end:
// its syntax characters, bare URL and e-mail starts, and a hard line break.
const INLINE_STOPS = /[\\<![`*~_@]|https?|ftp:|www\.| {2,}$/gi;
// An open or closing tag both marked's inline `tag` rule and CommonMark
// accept: its body is never read for emphasis. marked also allows `_` (and
// `:` when closing) in a tag name, CommonMark does not, and reads the body.
const HTML_TAG =
  /^(?:<\/[a-zA-Z][a-zA-Z0-9-]*\s*>|<[a-zA-Z][a-zA-Z0-9-]*(?:\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?)*?\s*\/?>)$/;
// A code span, link or emphasis that ends inside a tag hands the rest of the
// tag back to marked as text, so such a tag is scanned like text.
const TAG_BODY = /[^<>`\])]*>/y;
const TAG_OPEN = "<";
const ESCAPE = "\\";

export function isSpace(char: string): boolean {
  return char === "" || WHITESPACE.test(char);
}

// marked's `emStrongLDelim` does not count `~` after `*` or `_` as punctuation.
function isPunctuationAfter(delimiter: string, char: string): boolean {
  if (delimiter !== STRIKE && char === STRIKE) return false;
  return PUNCTUATION.test(char);
}

export function isDelimiter(char: string): char is EmphasisDelimiter {
  return EMPHASIS_DELIMITERS.some((delimiter) => delimiter === char);
}

// CommonMark 0.31.2 section 6.2: a left-flanking run is not followed by
// whitespace, and if followed by punctuation, is preceded by whitespace or
// punctuation. micromark also lets a run open before another delimiter.
// `_` never opens inside a word.
export function mayOpen(
  delimiter: string,
  before: string,
  after: string,
): boolean {
  if (isSpace(after)) return false;
  const followedByPunctuation = isPunctuationAfter(delimiter, after);
  const precededBySeparator = isSpace(before) || PUNCTUATION.test(before);
  const opensBefore = isDelimiter(after) || precededBySeparator;
  if (followedByPunctuation && !opensBefore) return false;
  return delimiter !== INTRAWORD_DELIMITER || !WORD_CHARACTER.test(before);
}

// Whether a run flanks the text on its `inner` side: left-flanking with the
// characters (before, after), right-flanking with (after, before).
function flanks(outer: string, inner: string, punctuation: RegExp): boolean {
  if (isSpace(inner)) return false;
  if (!punctuation.test(inner)) return true;
  return isSpace(outer) || punctuation.test(outer);
}

// Right-flanking under either parser's punctuation.
export function mayClose(before: string, after: string): boolean {
  return PUNCTUATION_SETS.some((set) => flanks(after, before, set));
}

// Right-flanking and not left-flanking under both parsers: a run neither
// marked nor CommonMark can read as an opener.
export function onlyCloses(before: string, after: string): boolean {
  return PUNCTUATION_SETS.every(
    (set) => flanks(after, before, set) && !flanks(before, after, set),
  );
}

function tagEnd(line: string, at: number): number {
  TAG_BODY.lastIndex = at + 1;
  if (!TAG_BODY.test(line)) return at;
  const end = TAG_BODY.lastIndex;
  return HTML_TAG.test(line.slice(at, end)) ? end : at;
}

export function nextPosition(line: string, at: number): number {
  const char = line.charAt(at);
  if (char === ESCAPE) return at + 2;
  if (char === TAG_OPEN) return Math.max(tagEnd(line, at), at + 1);
  return at + 1;
}

export function inlineStops(line: string): number {
  return line.match(INLINE_STOPS)?.length ?? 0;
}
