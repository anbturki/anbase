import {
  type EmphasisState,
  emphasisDepth,
  INITIAL_EMPHASIS,
} from "./markdown-limits-emphasis";
import { inlineStops } from "./markdown-limits-inline";
import { closesFence, openingFence } from "./markdown-limits-line";
import type { OpenTable, TableLine } from "./markdown-limits-table";

export interface MarkdownLimits {
  maxLength: number;
  maxNesting: number;
  maxInlineCost: number;
  maxListItemCost: number;
  maxBlocks: number;
  maxTableCells: number;
}

export const SCAN_MODE = {
  paragraph: "paragraph",
  table: "table",
  html: "html",
} as const;
export type ScanMode = (typeof SCAN_MODE)[keyof typeof SCAN_MODE];

// Every field is a primitive, or an array or object that is replaced, never
// mutated: the streaming scanner reads its unfinished last line on a shallow
// copy.
export interface ScanState {
  mode: ScanMode;
  fence: string | null;
  header: string | null;
  innerHeader: TableLine | null;
  table: OpenTable | null;
  cells: number;
  rawBlockSeen: boolean;
  blockEnded: boolean;
  orderedIndent: number | null;
  levels: number;
  emphasis: EmphasisState;
  stops: number;
  length: number;
  lines: number;
  closedCost: number;
  blocks: number;
  afterBlank: boolean;
  quoteDepth: number;
  splitsNext: boolean;
  quoteEvents: number;
  quoteLength: number;
  quoteMaxDepth: number;
  listOpen: boolean;
  items: readonly number[];
  itemFence: string | null;
  itemFenceIndent: number;
  itemFenceDepth: number;
  runLength: number;
  listCost: number;
}

// JavaScriptCore's regex engine gives up on marked's `paragraph` rule past
// about 87,000 lines, and marked then re-scans the rest once per line.
const MAX_PARAGRAPH_LINES = 50_000;
export const LINE_BREAK_LENGTH = 1;

export function initialScanState(): ScanState {
  return {
    mode: SCAN_MODE.paragraph,
    fence: null,
    header: null,
    innerHeader: null,
    table: null,
    cells: 0,
    rawBlockSeen: false,
    blockEnded: true,
    orderedIndent: null,
    levels: 0,
    emphasis: INITIAL_EMPHASIS,
    stops: 0,
    length: 0,
    lines: 0,
    closedCost: 0,
    blocks: 0,
    afterBlank: true,
    quoteDepth: 0,
    splitsNext: false,
    quoteEvents: 0,
    quoteLength: 0,
    quoteMaxDepth: 0,
    listOpen: false,
    items: [],
    itemFence: null,
    itemFenceIndent: 0,
    itemFenceDepth: 0,
    runLength: 0,
    listCost: 0,
  };
}

export function inFence(state: ScanState, line: string): boolean {
  if (state.fence !== null) {
    if (closesFence(line, state.fence)) state.fence = null;
    state.blockEnded = state.fence === null;
    return true;
  }
  if (state.rawBlockSeen) return false;
  state.fence = openingFence(line);
  if (state.fence !== null) state.header = null;
  return state.fence !== null;
}

export function closeParagraph(state: ScanState): void {
  state.closedCost += state.stops * state.length;
  state.levels = 0;
  state.emphasis = INITIAL_EMPHASIS;
  state.stops = 0;
  state.length = 0;
  state.lines = 0;
}

export function addLine(state: ScanState, line: string): void {
  const emphasis = emphasisDepth(line, state.emphasis);
  state.levels = Math.max(state.levels, emphasis.depth);
  state.emphasis = emphasis.state;
  state.stops += inlineStops(line);
  state.length += line.length + LINE_BREAK_LENGTH;
  state.lines += 1;
}

export function quoteCost(state: ScanState): number {
  return state.quoteEvents * state.quoteLength * state.quoteMaxDepth;
}

// marked's inline rules each read at most to the end of their paragraph, so
// a paragraph costs about its stops times its length.
export function scanExceeds(state: ScanState, limits: MarkdownLimits): boolean {
  if (state.levels > limits.maxNesting) return true;
  if (state.lines > MAX_PARAGRAPH_LINES) return true;
  if (state.blocks > limits.maxBlocks) return true;
  if (state.cells > limits.maxTableCells) return true;
  const listCost = state.listCost + quoteCost(state);
  if (listCost > limits.maxListItemCost) return true;
  const cost = state.closedCost + state.stops * state.length;
  return cost > limits.maxInlineCost;
}
