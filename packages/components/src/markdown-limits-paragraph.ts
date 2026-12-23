import { isTableHeader } from "./markdown-limits-blocks";
import { containerMarkers, lineDepth } from "./markdown-limits-line";
import { listLine } from "./markdown-limits-list";
import { quoteDepth, quoteLine } from "./markdown-limits-quote";
import {
  addLine,
  closeParagraph,
  type MarkdownLimits,
  type ScanState,
} from "./markdown-limits-state";
import { containerTableLine } from "./markdown-limits-table";

const QUOTE_PREFIX = /^(?: {0,3}> ?)*/;
const QUOTED_BLANK = /^[ \t]*$/;
// A setext underline or thematic break: marked starts a new block after it
// even where the pre-scan keeps one paragraph.
const BLOCK_RULE =
  /^ {0,3}(?:=+|-+|(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*$/;
// The lines marked lets interrupt a paragraph (its `paragraph` rule).
const PARAGRAPH_INTERRUPT = /^ {0,3}(?:(?:[*+-]|1[.)])[ \t]|#{1,6}(?:\s|$))/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
const ORDERED_ITEM = /^( {0,3})\d{1,9}[.)][ \t]/;
// A link reference definition or raw HTML block can run past a column-0
// fence or a list item line, so after one starts neither splits paragraphs.
const RAW_BLOCK_START = /^ {0,3}[<[]/;

function orderedItemIndent(line: string): number | null {
  return ORDERED_ITEM.exec(line)?.[1]?.length ?? null;
}

// Only `1.` interrupts a paragraph, but any number starts a sibling item of
// a list that is still open at the same or a shallower indent.
function continuesOrderedList(state: ScanState, line: string): boolean {
  if (state.rawBlockSeen || state.orderedIndent === null) return false;
  const indent = orderedItemIndent(line);
  return indent !== null && indent <= state.orderedIndent;
}

function startsBlock(state: ScanState, line: string, body: string): boolean {
  if (state.blockEnded || PARAGRAPH_INTERRUPT.test(body)) return true;
  return continuesOrderedList(state, line);
}

// Counts every paragraph, heading, list item and newly opened quote or list
// the line starts, the blocks the renderer builds one by one.
function countBlocks(
  state: ScanState,
  body: string,
  depth: number,
  startsBlock: boolean,
): void {
  const newQuotes = Math.max(0, depth - state.quoteDepth);
  const markers = state.itemFence === null ? containerMarkers(body) : 0;
  const opened = newQuotes + markers;
  const starts = startsBlock || state.splitsNext;
  state.blocks += starts ? Math.max(1, opened) : opened;
}

export function paragraphLine(
  state: ScanState,
  line: string,
  limits: MarkdownLimits,
) {
  if (RAW_BLOCK_START.test(line)) state.rawBlockSeen = true;
  if (lineDepth(line, limits.maxNesting) > limits.maxNesting) return true;
  const prefix = QUOTE_PREFIX.exec(line)?.[0] ?? "";
  const body = line.slice(prefix.length);
  const depth = quoteDepth(prefix);
  const starts = startsBlock(state, line, body);
  if (starts) {
    closeParagraph(state);
    state.orderedIndent = orderedItemIndent(line);
  } else if (body !== line) {
    state.orderedIndent = null;
  }
  listLine(state, line, body, depth);
  const rule = BLOCK_RULE.test(body);
  countBlocks(state, body, depth, starts || rule);
  quoteLine(state, line, depth);
  state.splitsNext = rule || (depth > 0 && QUOTED_BLANK.test(body));
  state.blockEnded = HEADING.test(body);
  state.header = isTableHeader(line) ? line : null;
  containerTableLine(state, line);
  addLine(state, line);
  return false;
}
