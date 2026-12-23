import { lineExceeds } from "./markdown-limits-scan";
import {
  initialScanState,
  type MarkdownLimits,
  type ScanState,
} from "./markdown-limits-state";

export type { MarkdownLimits } from "./markdown-limits-state";

// At these limits the costliest Markdown measured parses in under half a
// second with marked in both JavaScriptCore and V8, and renders in 1.1 s at
// most (a 25,000-cell table header: 0.7 s in Bun, 1.1 s in Node).
export const DEFAULT_MARKDOWN_LIMITS = {
  maxLength: 200_000,
  maxNesting: 64,
  maxInlineCost: 100_000_000,
  maxListItemCost: 10_000_000,
  maxBlocks: 5_000,
  maxTableCells: 25_000,
} as const satisfies MarkdownLimits;

export type MarkdownLimitsScanner = (markdown: string) => boolean;

export function resolveMarkdownLimits(
  limits: Partial<MarkdownLimits> = {},
): MarkdownLimits {
  return {
    maxLength: limits.maxLength ?? DEFAULT_MARKDOWN_LIMITS.maxLength,
    maxNesting: limits.maxNesting ?? DEFAULT_MARKDOWN_LIMITS.maxNesting,
    maxInlineCost:
      limits.maxInlineCost ?? DEFAULT_MARKDOWN_LIMITS.maxInlineCost,
    maxListItemCost:
      limits.maxListItemCost ?? DEFAULT_MARKDOWN_LIMITS.maxListItemCost,
    maxBlocks: limits.maxBlocks ?? DEFAULT_MARKDOWN_LIMITS.maxBlocks,
    maxTableCells:
      limits.maxTableCells ?? DEFAULT_MARKDOWN_LIMITS.maxTableCells,
  };
}

const LINE_BREAKS = /\r\n?|\n/g;
const TRAILING_CARRIAGE_RETURN = /\r$/;
const CARRIAGE_RETURN = "\r";
const LINE_FEED = "\n";

interface ScanProgress {
  scanned: string;
  state: ScanState;
  exceeded: boolean;
}

function freshProgress(): ScanProgress {
  return { scanned: "", state: initialScanState(), exceeded: false };
}

// A lone `\r` at the very end may still become `\r\n`.
function isCompleteBreak(match: RegExpExecArray, markdown: string): boolean {
  const atEnd = match.index + match[0].length === markdown.length;
  return !(atEnd && match[0] === CARRIAGE_RETURN);
}

function scanCompleteLines(
  progress: ScanProgress,
  markdown: string,
  limits: MarkdownLimits,
): void {
  let offset = progress.scanned.length;
  LINE_BREAKS.lastIndex = offset;
  let match = LINE_BREAKS.exec(markdown);
  while (match !== null && isCompleteBreak(match, markdown)) {
    const line = markdown.slice(offset, match.index);
    offset = match.index + match[0].length;
    if (lineExceeds(progress.state, line, limits)) {
      progress.exceeded = true;
      break;
    }
    match = LINE_BREAKS.exec(markdown);
  }
  progress.scanned = markdown.slice(0, offset);
}

// A `\r` read as a whole line break must not turn into half of a `\r\n`,
// nor into the trailing `\r` a fresh scan strips from the last line.
function continuesScan(scanned: string, markdown: string): boolean {
  if (!markdown.startsWith(scanned)) return false;
  const splitsBreak = scanned.endsWith(CARRIAGE_RETURN);
  if (splitsBreak && markdown.length === scanned.length) return false;
  return !splitsBreak || markdown.charAt(scanned.length) !== LINE_FEED;
}

// A linear pre-scan for input that marked (under both the block editor and
// streamdown) would parse in superlinear time. The scanner remembers the
// lines it has read, so a text that only grows costs its new lines per call.
export function createMarkdownLimitsScanner(
  limits: MarkdownLimits = DEFAULT_MARKDOWN_LIMITS,
): MarkdownLimitsScanner {
  let progress = freshProgress();
  return (markdown) => {
    if (markdown.length > limits.maxLength) return true;
    if (!continuesScan(progress.scanned, markdown)) progress = freshProgress();
    if (progress.exceeded) return true;
    scanCompleteLines(progress, markdown, limits);
    if (progress.exceeded) return true;
    // marked reads a trailing `\r` as a line break, never as text.
    const tail = markdown
      .slice(progress.scanned.length)
      .replace(TRAILING_CARRIAGE_RETURN, "");
    const lineEnded = false;
    return lineExceeds({ ...progress.state }, tail, limits, lineEnded);
  };
}

export function exceedsMarkdownLimits(
  markdown: string,
  limits: MarkdownLimits = DEFAULT_MARKDOWN_LIMITS,
): boolean {
  return createMarkdownLimitsScanner(limits)(markdown);
}
