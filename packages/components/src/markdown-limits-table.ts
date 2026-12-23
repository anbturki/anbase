import { endsTable, tableColumns } from "./markdown-limits-blocks";
import { emphasisDepth, INITIAL_EMPHASIS } from "./markdown-limits-emphasis";
import { inlineStops } from "./markdown-limits-inline";
import { quoteDepth } from "./markdown-limits-quote";
import { LINE_BREAK_LENGTH, type ScanState } from "./markdown-limits-state";

export interface TableLine {
  text: string;
  depth: number;
}

export interface OpenTable {
  columns: number;
  depth: number;
}

// Quote markers, list markers and indentation: marked strips them before it
// looks for a table inside a blockquote or a list item.
const CONTAINER_PREFIX =
  /^(?:[ \t]*(?:>|(?:[*+-]|\d{1,9}[.)])(?=[ \t]|$)) ?)*[ \t]*/;
const TOP_LEVEL_DEPTH = 0;

function containerLine(line: string): TableLine {
  const prefix = CONTAINER_PREFIX.exec(line)?.[0] ?? "";
  return { text: line.slice(prefix.length), depth: quoteDepth(prefix) };
}

function openTable(state: ScanState, columns: number, depth: number): void {
  state.table = { columns, depth };
  state.blocks += 1;
  state.cells += columns;
  state.innerHeader = null;
}

// Every row is padded to the header's cell count, however few it writes.
function addRow(state: ScanState, table: OpenTable): void {
  state.blocks += 1;
  state.cells += table.columns;
}

export function startsTopLevelTable(state: ScanState, line: string): boolean {
  const columns = state.header === null ? 0 : tableColumns(state.header, line);
  if (columns === 0) return false;
  openTable(state, columns, TOP_LEVEL_DEPTH);
  state.header = null;
  return true;
}

// Each cell is its own inline run, so a row never costs more than itself.
export function addTableRow(state: ScanState, line: string): void {
  const length = line.length + LINE_BREAK_LENGTH;
  state.closedCost += inlineStops(line) * length;
  const { depth } = emphasisDepth(line, INITIAL_EMPHASIS);
  state.levels = Math.max(state.levels, depth);
  state.lines += 1;
  if (state.table !== null) addRow(state, state.table);
}

// A lazy line may still be a row, so a row may sit in fewer quotes than the
// table, and a delimiter row in fewer quotes than its header.
function continuesTable(table: OpenTable, line: TableLine): boolean {
  return line.depth <= table.depth && !endsTable(line.text);
}

function innerColumns(header: TableLine | null, line: TableLine): number {
  if (header === null || line.depth > header.depth) return 0;
  return tableColumns(header.text, line.text);
}

// Any table, and any line marked may read as one, is counted here; outside
// a certain top-level table its lines are also costed as paragraph text.
export function containerTableLine(state: ScanState, line: string): void {
  const body = containerLine(line);
  const { table, innerHeader: header } = state;
  if (table !== null && continuesTable(table, body)) {
    addRow(state, table);
    return;
  }
  state.table = null;
  const columns = innerColumns(header, body);
  if (header !== null && columns > 0) {
    openTable(state, columns, header.depth);
    return;
  }
  state.innerHeader = body.text.trim() === "" ? null : body;
}

export function endTable(state: ScanState): void {
  state.table = null;
  state.innerHeader = null;
}
