import { CODE_LANGUAGE_PATTERN } from "./constants";

const BACKTICK = "`";
const MIN_FENCE_LENGTH = 3;
const BACKTICK_RUNS = /`+/g;
const LINE_ENDINGS = /\r\n|\r|\n/g;
const SPACE_OR_BACKTICK_EDGE = /^[ `]|[ `]$/;
const ONLY_SPACES = /^ *$/;
const BARE_DESTINATION = /^[^\s<>()\\\p{Cc}]+$/u;
const DESTINATION_ESCAPES = /[\\<>]/g;
const CONTROL_CHARACTERS = /\p{Cc}/gu;
const TITLE_ESCAPES = /[\\"]/g;

function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const run of text.matchAll(BACKTICK_RUNS)) {
    longest = Math.max(longest, run[0].length);
  }
  return longest;
}

// CommonMark 0.31.2 section 4.5: a fence closes only on a backtick run at
// least as long as the opening one, so the fence outruns every run inside.
function codeFence(content: string): string {
  const length = Math.max(MIN_FENCE_LENGTH, longestBacktickRun(content) + 1);
  return BACKTICK.repeat(length);
}

function codeLanguage(language: unknown): string {
  if (typeof language !== "string") return "";
  return CODE_LANGUAGE_PATTERN.test(language) ? language : "";
}

export function fencedCode(content: string, language: unknown): string {
  const fence = codeFence(content);
  return `${fence}${codeLanguage(language)}\n${content}\n${fence}`;
}

// CommonMark 0.31.2 section 6.1: a span closes on a backtick run of the same
// length, line endings read as spaces (and would otherwise end the paragraph),
// and one space is stripped from each side when both sides have one.
export function codeSpan(text: string): string {
  const content = text.replace(LINE_ENDINGS, " ");
  const delimiter = BACKTICK.repeat(longestBacktickRun(content) + 1);
  const needsPadding =
    SPACE_OR_BACKTICK_EDGE.test(content) && !ONLY_SPACES.test(content);
  const padding = needsPadding ? " " : "";
  return `${delimiter}${padding}${content}${padding}${delimiter}`;
}

// CommonMark 0.31.2 section 6.3: a bare destination cannot hold spaces,
// controls or unbalanced parentheses; the `<...>` form holds anything but
// line endings and unescaped `<`/`>`.
function linkDestination(href: string): string {
  if (href === "" || BARE_DESTINATION.test(href)) return href;
  const escaped = href
    .replace(DESTINATION_ESCAPES, (character) => `\\${character}`)
    .replace(CONTROL_CHARACTERS, (character) => encodeURIComponent(character));
  return `<${escaped}>`;
}

// CommonMark 0.31.2 section 6.3: a double-quoted title escapes `"` and `\`,
// and a blank line inside it ends the paragraph, so line endings become spaces.
function linkTitle(title: string): string {
  const escaped = title
    .replace(TITLE_ESCAPES, (character) => `\\${character}`)
    .replace(LINE_ENDINGS, " ");
  return `"${escaped}"`;
}

export function markdownLink(
  label: string,
  href: string,
  title: unknown,
): string {
  const destination = linkDestination(href);
  if (typeof title !== "string" || title === "") {
    return `[${label}](${destination})`;
  }
  return `[${label}](${destination} ${linkTitle(title)})`;
}
