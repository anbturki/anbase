// Direction rule ported from streamdown 2.6.0 `detectTextDirection`
// (Apache-2.0, Copyright 2023 Vercel, Inc.), with its link regex replaced by
// a linear scan because the original is quadratic on unmatched `[`.
import { MARKDOWN_AUTO_DIRECTION, type MarkdownDirection } from "./constants";

const CODE_FENCES = /(```|~~~)[\s\S]*?\1/g;
const HEADING_MARKERS = /^#{1,6}\s+/gm;
const EMPHASIS_MARKERS = /(\*{1,3}|_{1,3})/g;
const INLINE_CODE = /`[^`]*`/g;
const LINE_MARKERS = /^[\s>*\-+\d.]+/gm;
const RTL_CHARACTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LETTER = /\p{L}/u;

const RESOLVED_DIRECTION = {
  ltr: "ltr",
  rtl: "rtl",
} as const satisfies Record<string, MarkdownDirection>;
export type ResolvedTextDirection =
  (typeof RESOLVED_DIRECTION)[keyof typeof RESOLVED_DIRECTION];

// Same result as `[text](url)` -> `text` via /\[([^\]]*)\]\([^)]*\)/g, whose
// backtracking is quadratic on a run of unmatched `[`: a failed start fails
// for every `[` before the same `]`, so the scan resumes after it.
function unwrapLinks(text: string): string {
  let output = "";
  let from = 0;
  let open = text.indexOf("[");
  while (open !== -1) {
    const close = text.indexOf("]", open + 1);
    if (close === -1) break;
    if (text[close + 1] !== "(") {
      open = text.indexOf("[", close + 1);
      continue;
    }
    const end = text.indexOf(")", close + 2);
    if (end === -1) break;
    output += text.slice(from, open) + text.slice(open + 1, close);
    from = end + 1;
    open = text.indexOf("[", from);
  }
  return output + text.slice(from);
}

function stripMarkdownSyntax(markdown: string): string {
  const withoutCode = markdown
    .replace(CODE_FENCES, "")
    .replace(HEADING_MARKERS, "")
    .replace(EMPHASIS_MARKERS, "")
    .replace(INLINE_CODE, "");
  return unwrapLinks(withoutCode).replace(LINE_MARKERS, "");
}

/**
 * The direction streamdown's `detectTextDirection` gives a block under
 * `dir="auto"` (more right-to-left letters than left-to-right ones wins, a tie
 * goes to the first strong letter, no letters reads left to right), in time
 * linear in the text's length.
 */
export function detectMarkdownDirection(
  markdown: string,
): ResolvedTextDirection {
  let first: ResolvedTextDirection | undefined;
  let ltr = 0;
  let rtl = 0;
  for (const character of stripMarkdownSyntax(markdown)) {
    if (RTL_CHARACTER.test(character)) {
      first ??= RESOLVED_DIRECTION.rtl;
      rtl += 1;
    } else if (LETTER.test(character)) {
      first ??= RESOLVED_DIRECTION.ltr;
      ltr += 1;
    }
  }
  if (rtl > ltr) return RESOLVED_DIRECTION.rtl;
  if (ltr > rtl) return RESOLVED_DIRECTION.ltr;
  return first ?? RESOLVED_DIRECTION.ltr;
}

export function resolveMarkdownDirection(
  markdown: string,
  dir: MarkdownDirection,
): ResolvedTextDirection {
  if (dir === MARKDOWN_AUTO_DIRECTION) return detectMarkdownDirection(markdown);
  return dir;
}
