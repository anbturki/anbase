// Block shapes whose lines marked never reads as one paragraph, mirrored
// from marked 17's `html` and `table` block rules and its `splitCells`.
const HTML_BLOCK_TAGS =
  "(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)";
const HTML_TAG_START = `<\\/?${HTML_BLOCK_TAGS}(?: +|\\/?>|$)`;
// A paragraph is only interrupted by a lowercase tag at column 0; a new
// block may indent it and use any case.
const HTML_INTERRUPT = new RegExp(`^${HTML_TAG_START}`);
const HTML_BLOCK_START = new RegExp(`^ {0,3}${HTML_TAG_START}`, "i");
const DELIMITER_ROW = /^ {0,3}((?:\| *)?:?-+:? *(?:\| *:?-+:? *)*(?:\| *)?)$/;
const DELIMITER_MARK = /[:|]/;
const ALIGN_EDGE_PIPES = /^\||\| *$/g;
const HEADER_INDENT = /^ */;
// Lines another block rule would claim before the table rule sees them.
const NOT_A_HEADER = /^(?: {4}| {0,3}(?:\t|[-*_+>#`~<[=\d]))/;
// A superset of the lines that end a table's rows in marked and in micromark:
// blank, and any line that may open a heading, quote, code block, list, rule
// or HTML block. A list marker needs a space, a tab or the line's end after
// it, so a row starting with `**bold**` or `-1` stays a row; micromark ends
// the table at any ordered marker, marked only at `1.` and `1)`.
const TABLE_END =
  /^(?:[ \t]*$| {4}| {0,3}(?:\t|[>#<]|[*+-](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|`{3}|~{3}|(?:[-*_][ \t]*){3,}$))/;
const PIPE = /\|/g;
const ALIGN_SEPARATOR = "|";
const CELL_SEPARATOR = " |";
const ESCAPE = "\\";

export function startsHtmlBlock(line: string, atBlockStart: boolean): boolean {
  const start = atBlockStart ? HTML_BLOCK_START : HTML_INTERRUPT;
  return start.test(line);
}

export function isTableHeader(line: string): boolean {
  return !NOT_A_HEADER.test(line);
}

export function endsTable(line: string): boolean {
  return TABLE_END.test(line);
}

function isEscaped(text: string, at: number): boolean {
  let escaped = false;
  for (let before = at - 1; text.charAt(before) === ESCAPE; before -= 1) {
    escaped = !escaped;
  }
  return escaped;
}

function headerCells(header: string): number {
  const row = header.replace(PIPE, (pipe, at: number, text: string) =>
    isEscaped(text, at) ? pipe : CELL_SEPARATOR,
  );
  const cells = row.split(CELL_SEPARATOR);
  if (cells[0]?.trim() === "") cells.shift();
  if (cells.at(-1)?.trim() === "") cells.pop();
  return cells.length;
}

// The table's column count when `line` is a delimiter row matching
// `header`, else 0. marked pads or cuts every row to this many cells.
export function tableColumns(header: string, line: string): number {
  const align = DELIMITER_ROW.exec(line)?.[1];
  if (align === undefined || !DELIMITER_MARK.test(align)) return 0;
  const inner = align.replace(ALIGN_EDGE_PIPES, "");
  const columns = inner.split(ALIGN_SEPARATOR).length;
  const matches = headerCells(header.replace(HEADER_INDENT, "")) === columns;
  return matches ? columns : 0;
}
