import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  exceedsMarkdownLimits,
  resolveMarkdownLimits,
} from "../src/markdown-limits";

// The oracles are the parsers that read the text in production: marked 18,
// remark-parse and remark-gfm as the installed streamdown resolves them
// (Markdown), and marked 17 as @anbase/block-editor pins it (fromMarkdown).
const fromStreamdown = createRequire(import.meta.resolve("streamdown"));
const fromBlockEditor = createRequire(
  new URL("../../block-editor/package.json", import.meta.url),
);

async function load<T>(resolve: NodeJS.Require, specifier: string): Promise<T> {
  return import(pathToFileURL(resolve.resolve(specifier)).href);
}

// A table cell also carries `header: true`, so `header` is not always a list.
interface Token {
  type?: string;
  tokens?: Token[];
  items?: Token[];
  header?: Token[] | boolean;
  rows?: Token[][];
}
interface MdastNode {
  type: string;
  children?: MdastNode[];
}
interface MarkedModule {
  Lexer: { lex(src: string, options: { gfm: boolean }): Token[] };
}
interface Processor {
  use(plugin: unknown): Processor;
  parse(src: string): MdastNode;
}

const marked18 = await load<MarkedModule>(fromStreamdown, "marked");
const marked17 = await load<MarkedModule>(fromBlockEditor, "marked");
const { unified } = await load<{ unified: () => Processor }>(
  fromStreamdown,
  "unified",
);
const remarkParse = (
  await load<{ default: unknown }>(fromStreamdown, "remark-parse")
).default;
const remarkGfm = (
  await load<{ default: unknown }>(fromStreamdown, "remark-gfm")
).default;
const micromark = unified().use(remarkParse).use(remarkGfm);

const SPAN_TYPES = new Set(["em", "strong", "del", "emphasis", "delete"]);
const CASES = 3_000;
const SEED = 20_261_005;
const NESTING_LIMITS = [1, 2];

function tokenDepth(token: Token): number {
  const header = Array.isArray(token.header) ? token.header : [];
  const cells = [...header, ...(token.rows ?? []).flat()];
  const children = [...(token.tokens ?? []), ...(token.items ?? []), ...cells];
  const own = SPAN_TYPES.has(token.type ?? "") ? 1 : 0;
  return own + Math.max(0, ...children.map(tokenDepth));
}

function mdastDepth(node: MdastNode): number {
  const own = SPAN_TYPES.has(node.type) ? 1 : 0;
  return own + Math.max(0, ...(node.children ?? []).map(mdastDepth));
}

function parsedDepth(markdown: string): number {
  const lexed = (marked: MarkedModule) =>
    Math.max(0, ...marked.Lexer.lex(markdown, { gfm: true }).map(tokenDepth));
  return Math.max(
    lexed(marked17),
    lexed(marked18),
    mdastDepth(micromark.parse(markdown)),
  );
}

// mulberry32: a small seeded generator, so a failure always reproduces.
function seeded(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
}

const PREFIXES = ["", "", "", "> ", "- ", "1. ", "2. ", "  "];
const INLINE = [
  "`",
  "`",
  "``",
  "|",
  "|",
  "*a ",
  "a* ",
  " *a",
  "a*",
  "**",
  "_a ",
  " b_",
  "*",
  "_",
  "~~",
  "x",
  " ",
  ".",
  "[l](u)",
  "<b>",
  "\\*",
  "(",
];
const BLOCK_LINES = [
  "---",
  "***",
  "===",
  "> q",
  "A | B",
  "--- | ---",
  "| a | b |",
  "|---|---|",
  "# h",
  "    code",
  "[x]: /u",
  "",
];

function line(rand: (n: number) => number): string {
  if (rand(5) === 0) return BLOCK_LINES[rand(BLOCK_LINES.length)] ?? "";
  let text = PREFIXES[rand(PREFIXES.length)] ?? "";
  for (let count = 1 + rand(10); count > 0; count -= 1) {
    text += INLINE[rand(INLINE.length)] ?? "";
  }
  return text;
}

// A backtick opened before a block boundary or a cell pipe, closed after it.
const SPAN_OPENERS = [
  "x `",
  "`x | ",
  "A | B\n--- | ---\n`x | ",
  "> A | B\n> --- | ---\n> `x | ",
  "- A | B\n  --- | ---\n  `x | ",
];
const SPAN_BODY = ["*a ", "*b ", "`", "`", " ", "c* ", "a* ", "|", "**", "x"];

function crossing(rand: (n: number) => number): string {
  const opener = SPAN_OPENERS[rand(SPAN_OPENERS.length)] ?? "";
  let body = "";
  for (let count = 3 + rand(8); count > 0; count -= 1) {
    body += SPAN_BODY[rand(SPAN_BODY.length)] ?? "";
  }
  if (!opener.endsWith("`")) return `${opener}${body}\n--- | ---`;
  const boundary = BLOCK_LINES[rand(BLOCK_LINES.length)] ?? "";
  return [opener, boundary, body].join("\n");
}

function document(rand: (n: number) => number): string {
  if (rand(2) === 0) return crossing(rand);
  const lines = Array.from({ length: 2 + rand(6) }, () => line(rand));
  return lines.join("\n");
}

// CPU-bound seeded fuzz: a loaded full-suite run takes it past bun's 5 s default.
const FUZZ_TIMEOUT_MS = 120_000;

describe("the nesting bound against marked 17, marked 18 and micromark", () => {
  test(
    `${CASES} seeded documents never nest past a limit the scan allows`,
    () => {
      const rand = seeded(SEED);
      const missed: string[] = [];
      for (let index = 0; index < CASES; index += 1) {
        const markdown = document(rand);
        const depth = parsedDepth(markdown);
        for (const maxNesting of NESTING_LIMITS) {
          const limits = resolveMarkdownLimits({ maxNesting });
          const allowed = !exceedsMarkdownLimits(markdown, limits);
          if (allowed && depth > maxNesting)
            missed.push(JSON.stringify(markdown));
        }
      }
      expect(missed).toEqual([]);
    },
    FUZZ_TIMEOUT_MS,
  );
});

// Runs right after another attention marker, where micromark lets a `*` run
// close, so CommonMark's rule of three may keep a closer from using it.
const ATTENTION_UNITS = [
  "b_*a",
  "b_**a",
  "b~*a",
  "b~**a",
  "b_***a",
  "b_****a",
  " *a",
  " **a",
  " ***a",
  " a*",
  " a*.",
  " **a.",
  " a**",
  " a***",
  " a****",
  " a*****",
  "a*a",
  "a**a",
  "a*_ ",
  "\n",
  " _ ",
  " ~ ",
  "a",
  " ",
  ".",
];
const ATTENTION_CASES = 20_000;

function attention(rand: (n: number) => number): string {
  let text = "";
  for (let count = 3 + rand(14); count > 0; count -= 1) {
    text += ATTENTION_UNITS[rand(ATTENTION_UNITS.length)] ?? "";
  }
  return text;
}

function firstAllowedPastDepth(markdown: string, depth: number): boolean {
  for (let maxNesting = 1; maxNesting < depth; maxNesting += 1) {
    const limits = resolveMarkdownLimits({ maxNesting });
    if (!exceedsMarkdownLimits(markdown, limits)) return true;
  }
  return false;
}

describe("the nesting bound against the rule of three", () => {
  test(
    `${ATTENTION_CASES} seeded runs after attention markers`,
    () => {
      const rand = seeded(SEED);
      const missed: string[] = [];
      for (let index = 0; index < ATTENTION_CASES; index += 1) {
        const markdown = attention(rand);
        if (firstAllowedPastDepth(markdown, parsedDepth(markdown)))
          missed.push(JSON.stringify(markdown));
      }
      expect(missed).toEqual([]);
    },
    FUZZ_TIMEOUT_MS,
  );
});
