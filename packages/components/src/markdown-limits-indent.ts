// Line shapes as marked 17's `list` tokenizer reads them: it counts a tab as
// four columns and gives a list item's content its own indent.
const TAB_COLUMNS = 4;
const TAB = "\t";
const LEADING_WHITESPACE = /^[ \t]*/;
const LIST_MARKER = /^(?:[*+-]|\d{1,9}[.)])(?=[ \t]|$)/;
const MARKER_GAP = /^[ \t]*/;
export const THEMATIC_BREAK =
  /^(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/;
export const HEADING = /^#{1,6}(?:[ \t]|$)/;
export const FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;
export const FENCE_LIKE = /^(?:`{3}|~{3})/;
// A marker followed by more than four spaces starts its content one column
// after the marker; the rest is indented code.
const MAX_MARKER_GAP = 4;

export interface Indented {
  columns: number;
  rest: string;
  tabbed: boolean;
}

export function indented(body: string): Indented {
  const lead = LEADING_WHITESPACE.exec(body)?.[0] ?? "";
  let columns = 0;
  for (const char of lead) columns += char === TAB ? TAB_COLUMNS : 1;
  return { columns, rest: body.slice(lead.length), tabbed: lead.includes(TAB) };
}

export function startsListItem(rest: string): boolean {
  return LIST_MARKER.test(rest) && !THEMATIC_BREAK.test(rest);
}

export function contentColumn(line: Indented): number | null {
  const marker = LIST_MARKER.exec(line.rest)?.[0];
  if (marker === undefined) return null;
  const after = line.rest.slice(marker.length);
  const gap = MARKER_GAP.exec(after)?.[0] ?? "";
  if (line.tabbed || gap.includes(TAB)) return null;
  const blank = gap.length === after.length;
  const width = blank || gap.length > MAX_MARKER_GAP ? 1 : gap.length;
  return line.columns + marker.length + width;
}
