import {
  LINE_BREAK_LENGTH,
  quoteCost,
  type ScanState,
} from "./markdown-limits-state";

const QUOTE_MARKER = ">";

export function quoteDepth(prefix: string): number {
  return prefix.split(QUOTE_MARKER).length - 1;
}

// marked re-reads the rest of a blockquote each time a line drops out of a
// nested quote or a quoted list without a blank line, recursing once per
// such line, so a quote costs those lines times its length and depth.
export function quoteLine(state: ScanState, line: string, depth: number) {
  const open = state.quoteLength > 0;
  if (open || depth > 0) {
    state.quoteLength += line.length + LINE_BREAK_LENGTH;
    state.quoteMaxDepth = Math.max(state.quoteMaxDepth, depth);
    if (depth < state.quoteDepth) state.quoteEvents += 1;
  }
  state.quoteDepth = depth;
}

// Only a blank line ends every blockquote.
export function endQuotes(state: ScanState): void {
  state.listCost += quoteCost(state);
  state.quoteEvents = 0;
  state.quoteLength = 0;
  state.quoteMaxDepth = 0;
  state.quoteDepth = 0;
  state.splitsNext = false;
}
