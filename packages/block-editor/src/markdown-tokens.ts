import type { Token, Tokens } from "marked";

// Visible and read back as plain text: `|` never opens a table without a
// delimiter row, which one paragraph per row never has.
const TABLE_CELL_SEPARATOR = " | ";
const TASK_PREFIX = { checked: "[x] ", open: "[ ] " } as const;

// CommonMark 0.31.2 section 6.8: a soft line break, with the spaces around it,
// renders as a line ending or a space; the editor shows line endings, so it
// becomes a space. Hard breaks are `br` tokens and never reach this.
const SOFT_BREAK = /[ \t]*\n[ \t]*/g;
const SOFT_BREAK_TEXT = " ";

function isText(token: Token): token is Tokens.Text {
  return token.type === "text";
}

function isTable(token: Token): token is Tokens.Table {
  return token.type === "table";
}

function isCheckbox(token: Token): token is Tokens.Checkbox {
  return token.type === "checkbox";
}

function isListItem(token: Token): token is Tokens.ListItem {
  return token.type === "list_item";
}

function isList(token: Token): token is Tokens.List {
  return token.type === "list";
}

function textToken(text: string, raw = text): Tokens.Text {
  return { type: "text", raw, text };
}

export function softBreaksToSpaces(tokens: Token[]): void {
  for (const token of tokens) {
    if (isText(token) && token.tokens === undefined) {
      token.text = token.text.replace(SOFT_BREAK, SOFT_BREAK_TEXT);
    }
  }
}

function checkboxText(checkbox: Tokens.Checkbox): Tokens.Text {
  const prefix = checkbox.checked ? TASK_PREFIX.checked : TASK_PREFIX.open;
  return textToken(prefix, checkbox.raw);
}

function paragraphToken(
  raw: string,
  text: string,
  tokens: Token[],
): Tokens.Paragraph {
  return { type: "paragraph", raw, text, tokens };
}

function rowParagraph(cells: Tokens.TableCell[], raw: string) {
  const tokens: Token[] = [];
  cells.forEach((cell, index) => {
    if (index > 0) tokens.push(textToken(TABLE_CELL_SEPARATOR));
    for (const token of cell.tokens) tokens.push(token);
  });
  const text = cells.map((cell) => cell.text).join(TABLE_CELL_SEPARATOR);
  return paragraphToken(raw, text, tokens);
}

// The last row carries the table's raw text: @tiptap/markdown reads blank
// lines a block absorbed from the end of its raw.
function tableParagraphs(table: Tokens.Table): Tokens.Paragraph[] {
  const rows = [table.header, ...table.rows];
  const lastRow = rows.length - 1;
  return rows.map((cells, index) =>
    rowParagraph(cells, index === lastRow ? table.raw : ""),
  );
}

// In a tight list the checkbox sits before the item's text block, which
// @tiptap/markdown then reads as raw text; it joins that block's inline run.
function taskItem(item: Tokens.ListItem): void {
  const [first, second] = item.tokens;
  if (first === undefined || !isCheckbox(first)) return;
  const prefix = checkboxText(first);
  if (second !== undefined && isText(second) && second.tokens !== undefined) {
    second.tokens.unshift(prefix);
    item.tokens.shift();
    return;
  }
  item.tokens[0] = paragraphToken(first.raw, prefix.text, [prefix]);
}

function childTokens(token: Token): Token[] | undefined {
  return "tokens" in token ? token.tokens : undefined;
}

function rewriteToken(token: Token): Token[] {
  if (isTable(token)) return tableParagraphs(token);
  if (isCheckbox(token)) return [checkboxText(token)];
  if (isListItem(token)) taskItem(token);
  if (isList(token)) {
    for (const item of token.items) rewriteToken(item);
  }
  const children = childTokens(token);
  if (children !== undefined) rewriteTokens(children);
  return [token];
}

// Blocks the editor has no node for keep their content: a GFM table becomes
// one paragraph per row, a task item's checkbox becomes `[x] ` or `[ ] `.
// Rewritten in place, without spreading: a long inline run can hold more
// tokens than a call accepts arguments.
export function rewriteTokens(tokens: Token[]): void {
  const rewritten = tokens.flatMap(rewriteToken);
  tokens.length = 0;
  for (const token of rewritten) tokens.push(token);
}
