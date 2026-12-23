import { endsTable, startsHtmlBlock } from "./markdown-limits-blocks";
import { closeListRun, leaveLists } from "./markdown-limits-list";
import { paragraphLine } from "./markdown-limits-paragraph";
import { endQuotes } from "./markdown-limits-quote";
import {
  closeParagraph,
  inFence,
  type MarkdownLimits,
  SCAN_MODE,
  type ScanState,
  scanExceeds,
} from "./markdown-limits-state";
import {
  addTableRow,
  endTable,
  startsTopLevelTable,
} from "./markdown-limits-table";

const BLANK_LINE = /^[ \t]*$/;
function leaveTable(state: ScanState): void {
  state.mode = SCAN_MODE.paragraph;
  state.table = null;
  closeParagraph(state);
}

// An HTML block runs to the next blank line and none of it is Markdown.
function htmlLine(state: ScanState, line: string): boolean {
  if (state.mode === SCAN_MODE.html) {
    if (BLANK_LINE.test(line)) {
      state.mode = SCAN_MODE.paragraph;
      state.blockEnded = true;
    }
    return true;
  }
  if (!startsHtmlBlock(line, state.blockEnded)) return false;
  closeParagraph(state);
  state.blocks += 1;
  state.mode = SCAN_MODE.html;
  state.rawBlockSeen = true;
  state.header = null;
  return true;
}

function startsTable(state: ScanState, line: string): boolean {
  if (!startsTopLevelTable(state, line)) return false;
  closeParagraph(state);
  state.mode = SCAN_MODE.table;
  return true;
}

// A column-0 fence ends every list item and quote, but marked only lets it
// interrupt a paragraph when a line break follows it.
function fenceLine(state: ScanState, line: string, ended: boolean): boolean {
  const opening = state.fence === null;
  if (opening && !ended && !state.blockEnded) return false;
  if (!inFence(state, line)) return false;
  if (opening) {
    state.blocks += 1;
    leaveLists(state);
  }
  return true;
}

function blankLine(state: ScanState): void {
  state.blockEnded = true;
  state.header = null;
  endTable(state);
  closeListRun(state);
  endQuotes(state);
}

function blockLine(
  state: ScanState,
  line: string,
  limits: MarkdownLimits,
  ended: boolean,
) {
  if (state.mode === SCAN_MODE.table) {
    if (!endsTable(line)) {
      addTableRow(state, line);
      return false;
    }
    leaveTable(state);
  }
  if (htmlLine(state, line) || fenceLine(state, line, ended)) {
    endTable(state);
    return false;
  }
  if (BLANK_LINE.test(line)) {
    blankLine(state);
    return false;
  }
  if (startsTable(state, line)) return false;
  return paragraphLine(state, line, limits);
}

// Counts are summed per paragraph, as far as marked's inline scans reach,
// and a paragraph is only split where marked must split it.
export function lineExceeds(
  state: ScanState,
  line: string,
  limits: MarkdownLimits,
  ended = true,
): boolean {
  if (blockLine(state, line, limits, ended)) return true;
  state.afterBlank = BLANK_LINE.test(line);
  return scanExceeds(state, limits);
}
