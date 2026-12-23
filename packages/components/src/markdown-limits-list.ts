import {
  contentColumn,
  FENCE,
  FENCE_LIKE,
  HEADING,
  type Indented,
  indented,
  startsListItem,
  THEMATIC_BREAK,
} from "./markdown-limits-indent";
import { LINE_BREAK_LENGTH, type ScanState } from "./markdown-limits-state";

// Inside a list item marked lexes a paragraph one line at a time and
// re-reads the whole paragraph so far on each line, so each line costs the
// paragraph's length so far. These rules mirror marked 17's `list`
// tokenizer and block rules, erring towards one longer paragraph.

// Past three columns of relative indent a line is indented code, which
// marked appends to the paragraph.
const MAX_BLOCK_INDENT = 3;
// Every list item's content starts at column two or later, so after a blank
// line a line at column one or less has left them all.
const LIST_EXIT_COLUMN = 1;
// JavaScriptCore re-reads a paragraph about ten times slower per character
// once it is longer than this (marked 17.0.6).
const FAST_RUN_LENGTH = 8_000;
const SLOW_RUN_WEIGHT = 10;

export function closeListRun(state: ScanState): void {
  state.runLength = 0;
}

function runWeight(length: number): number {
  return length > FAST_RUN_LENGTH ? SLOW_RUN_WEIGHT : 1;
}

function addRun(state: ScanState, line: string): void {
  state.runLength += line.length + LINE_BREAK_LENGTH;
  state.listCost += state.runLength * runWeight(state.runLength);
}

export function leaveLists(state: ScanState): void {
  closeListRun(state);
  state.listOpen = false;
  state.items = [];
  state.itemFence = null;
}

// The stack only holds items that are certainly still open: any line left
// of an item's content may have ended it.
function openItems(state: ScanState, depth: number, columns: number) {
  if (depth > 0) return [];
  const kept = state.items.findIndex((column) => column > columns);
  return kept === -1 ? state.items : state.items.slice(0, kept);
}

// A block start marked cannot read as paragraph text at any nesting level.
function certainStart(state: ScanState, depth: number, at: Indented) {
  if (at.columns <= MAX_BLOCK_INDENT) return true;
  const content = depth === 0 && !at.tabbed ? state.items.at(-1) : undefined;
  if (content === undefined || at.columns < content) return false;
  return at.columns - content <= MAX_BLOCK_INDENT;
}

// Only an unquoted item's column is kept: the stack is read in that frame.
function startItem(
  state: ScanState,
  line: string,
  depth: number,
  at: Indented,
) {
  closeListRun(state);
  state.listOpen = true;
  const column = depth === 0 ? contentColumn(at) : null;
  if (column !== null) state.items = [...state.items, column];
  addRun(state, line);
}

// Leaves the item's code block on any line that might close it or end it.
function staysInFence(state: ScanState, depth: number, at: Indented) {
  if (depth !== state.itemFenceDepth) return false;
  if (at.rest !== "" && at.columns < state.itemFenceIndent) return false;
  return !FENCE_LIKE.test(at.rest);
}

function leavesAllLists(state: ScanState, depth: number, at: Indented) {
  if (depth > 0 || at.columns > LIST_EXIT_COLUMN) return false;
  if (state.afterBlank) return true;
  return HEADING.test(at.rest) || FENCE.test(at.rest);
}

function blockStart(state: ScanState, depth: number, at: Indented): boolean {
  const fence = FENCE.exec(at.rest)?.[0];
  const opens = HEADING.test(at.rest) || THEMATIC_BREAK.test(at.rest);
  if (fence === undefined && !opens) return false;
  closeListRun(state);
  if (fence !== undefined && state.listOpen) {
    state.itemFence = fence;
    state.itemFenceIndent = at.columns;
    state.itemFenceDepth = depth;
  }
  return true;
}

// True for a line inside an item's code block or closing it.
function fencedLine(state: ScanState, depth: number, at: Indented): boolean {
  if (state.itemFence === null) return false;
  if (staysInFence(state, depth, at)) return true;
  state.itemFence = null;
  if (!FENCE_LIKE.test(at.rest)) return false;
  closeListRun(state);
  return true;
}

function breaksRun(
  state: ScanState,
  line: string,
  depth: number,
  at: Indented,
): boolean {
  if (at.rest === "") {
    closeListRun(state);
    return true;
  }
  const isItem = startsListItem(at.rest);
  if (!isItem && leavesAllLists(state, depth, at)) leaveLists(state);
  if (!certainStart(state, depth, at)) return false;
  if (!isItem) return blockStart(state, depth, at);
  startItem(state, line, depth, at);
  return true;
}

export function listLine(
  state: ScanState,
  line: string,
  body: string,
  depth: number,
): void {
  const at = indented(body);
  if (fencedLine(state, depth, at)) return;
  state.items = openItems(state, depth, at.columns);
  if (breaksRun(state, line, depth, at)) return;
  if (state.listOpen) addRun(state, line);
}
