export type JsonTokenKind = "key" | "str" | "num" | "bool" | "null" | "punc";

export const JSON_TOKEN_COLOR: Record<JsonTokenKind, string> = {
  key: "var(--foreground)",
  str: "var(--success)",
  num: "var(--info)",
  bool: "var(--primary)",
  null: "var(--muted-foreground)",
  punc: "color-mix(in oklch, var(--muted-foreground) 70%, transparent)",
};

const TOKEN =
  /"(?:\\.|[^"\\])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

export function tokenizeJson(
  src: string,
): { text: string; kind: JsonTokenKind }[] {
  const out: { text: string; kind: JsonTokenKind }[] = [];
  let last = 0;
  for (const m of src.matchAll(TOKEN)) {
    if (m.index > last)
      out.push({ text: src.slice(last, m.index), kind: "punc" });
    const s = m[0];
    if (s[0] === '"') {
      if (m[1]) {
        const q = s.lastIndexOf('"') + 1;
        out.push({ text: s.slice(0, q), kind: "key" });
        out.push({ text: s.slice(q), kind: "punc" });
      } else {
        out.push({ text: s, kind: "str" });
      }
    } else if (s === "true" || s === "false") {
      out.push({ text: s, kind: "bool" });
    } else if (s === "null") {
      out.push({ text: s, kind: "null" });
    } else {
      out.push({ text: s, kind: "num" });
    }
    last = m.index + s.length;
  }
  if (last < src.length) out.push({ text: src.slice(last), kind: "punc" });
  return out;
}

export interface JsonSpan {
  key: number;
  text: string;
  kind: JsonTokenKind;
}

export interface JsonLine {
  /** Depth in the tree, one per two-space indent step. */
  indent: number;
  /** Tokens with the leading indent removed - the gutter and guides draw it instead. */
  spans: JsonSpan[];
  /**
   * Index of the line closing the block this one opens, when it opens one. Collapsing a
   * line hides everything up to and including that index, and borrows its bracket so the
   * folded line still reads as balanced JSON.
   */
  closesAt?: number;
}

const INDENT_WIDTH = 2;

// splitTokenLines breaks the token stream on newlines. JSON.stringify escapes a newline
// inside a string as \n, so a literal one can only ever be structural.
function splitTokenLines(
  tokens: { text: string; kind: JsonTokenKind }[],
): JsonSpan[][] {
  const lines: JsonSpan[][] = [];
  let current: JsonSpan[] = [];
  let key = 0;

  for (const token of tokens) {
    const parts = token.text.split("\n");
    for (const [i, part] of parts.entries()) {
      if (i > 0) {
        lines.push(current);
        current = [];
      }
      if (part !== "") {
        current.push({ key: key++, text: part, kind: token.kind });
      }
    }
  }
  lines.push(current);
  return lines;
}

function leadingIndent(spans: JsonSpan[]): number {
  const first = spans[0];
  if (first?.kind !== "punc") return 0;
  const spaces = first.text.length - first.text.trimStart().length;
  return Math.floor(spaces / INDENT_WIDTH);
}

function stripIndent(spans: JsonSpan[]): JsonSpan[] {
  const first = spans[0];
  if (first?.kind !== "punc") return spans;
  const trimmed = first.text.trimStart();
  return trimmed === ""
    ? spans.slice(1)
    : [{ ...first, text: trimmed }, ...spans.slice(1)];
}

/**
 * jsonLines turns pretty-printed JSON into the rows a viewer draws: one entry per line,
 * carrying its own depth and, where it opens an object or an array, the line that closes it.
 *
 * Depth comes from the indentation rather than from counting brackets, which is safe only
 * because the text is always JSON.stringify's own two-space output - a hand-written file
 * would need a real parser.
 */
export function jsonLines(text: string): JsonLine[] {
  const rows = splitTokenLines(tokenizeJson(text)).map((spans) => ({
    indent: leadingIndent(spans),
    spans: stripIndent(spans),
  }));

  return rows.map((row, i) => {
    const next = rows[i + 1];
    if (!next || next.indent <= row.indent) return row;

    const closesAt = rows.findIndex(
      (later, j) => j > i && later.indent <= row.indent,
    );
    return closesAt === -1 ? row : { ...row, closesAt };
  });
}
