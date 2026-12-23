import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";
import { parseOrLiteral } from "../src/markdown-literal";
import type { MarkdownMentions } from "../src/types";

const OVERFLOW_REPEAT = 5_000;
const NESTED_QUOTES = "> > > > > x";

const wiki: MarkdownMentions = {
  pattern: /\[\[(\w+):([\w-]+)\]\]/,
  write: (kind, id) => `[[${kind}:${id}]]`,
  read: (token) => {
    const [, kind, id] = /^\[\[(\w+):([\w-]+)\]\]$/.exec(token) ?? [];
    return kind === undefined || id === undefined ? undefined : { kind, id };
  },
};

function quoteDepth(node: JSONContent | undefined): number {
  if (node?.type !== "blockquote") return 0;
  return 1 + quoteDepth(node.content?.[0]);
}

function texts(node: JSONContent): string[] {
  if (node.type === "text") return [node.text ?? ""];
  return (node.content ?? []).flatMap(texts);
}

function isLiteral(parsed: JSONContent, markdown: string): boolean {
  const onlyParagraphs = (parsed.content ?? []).every(
    (block) => block.type === "paragraph",
  );
  return onlyParagraphs && texts(parsed).join("") === markdown;
}

function namedError(name: string): Error {
  const error = new Error("too much recursion");
  error.name = name;
  return error;
}

describe("nesting deeper than the parser's stack", () => {
  const cases: Record<string, string> = {
    blockquotes: `${">".repeat(OVERFLOW_REPEAT)} x`,
    "inline list markers": `${"- ".repeat(OVERFLOW_REPEAT)}x`,
  };
  for (const [name, markdown] of Object.entries(cases)) {
    test(`${name} stay their literal text`, () => {
      const parsed = fromMarkdown(markdown);
      expect(parsed.content?.map((block) => block.type)).toEqual(["paragraph"]);
      expect(texts(parsed).join("")).toBe(markdown);
    });
  }

  test("deep emphasis still parses", () => {
    const stars = "*".repeat(OVERFLOW_REPEAT);
    expect(texts(fromMarkdown(`${stars}x${stars}`)).join("")).toContain("x");
  });

  test("blank lines still separate the literal paragraphs", () => {
    const deep = `${">".repeat(OVERFLOW_REPEAT)} x`;
    const parsed = fromMarkdown(`a\n\n${deep}`);
    expect(parsed.content?.length).toBe(2);
  });
});

describe("nested lists marked would build level by level", () => {
  const NESTING = DEFAULT_MARKDOWN_LIMITS.maxNesting;
  // marked builds nested lists in superlinear time: 400 levels take about
  // 0.2 s once the nesting limit is lifted.
  const COSTLY_LEVELS = 400;

  function nestedList(levels: number): string {
    return Array.from(
      { length: levels },
      (_, level) => `${"  ".repeat(level)}- x`,
    ).join("\n");
  }

  function listDepth(node: JSONContent | undefined): number {
    const inner = (node?.content ?? []).map(listDepth);
    const own = node?.type === "bulletList" ? 1 : 0;
    return own + Math.max(0, ...inner);
  }

  // Each list level is a list and a list item in the document.
  const EVERY_LEVEL = { maxDepth: 2 * COSTLY_LEVELS };

  test("up to the nesting limit, every level parses", () => {
    const parsed = fromMarkdown(nestedList(NESTING), undefined, EVERY_LEVEL);
    expect(listDepth(parsed)).toBe(NESTING);
  });

  test("past it, the list stays literal text and never reaches marked", () => {
    for (const levels of [NESTING + 1, COSTLY_LEVELS]) {
      const markdown = nestedList(levels);
      const parsed = fromMarkdown(markdown, undefined, EVERY_LEVEL);
      expect(listDepth(parsed)).toBe(0);
      expect(texts(parsed).join("\n")).toBe(markdown);
    }
  });
});

describe("maxDepth", () => {
  test("keeps every level under the default", () => {
    expect(quoteDepth(fromMarkdown(NESTED_QUOTES).content?.[0])).toBe(5);
  });

  test("flattens levels past the configured depth", () => {
    const parsed = fromMarkdown(NESTED_QUOTES, undefined, { maxDepth: 2 });
    expect(quoteDepth(parsed.content?.[0])).toBe(2);
    expect(texts(parsed)).toEqual(["x"]);
  });

  test("a flattened mention is written in the conversion's own format", () => {
    const parsed = fromMarkdown("> > > see [[user:ada]]", wiki, {
      maxDepth: 1,
    });
    expect(texts(parsed)).toEqual(["see [[user:ada]]"]);
  });
});

describe("stack overflow while parsing", () => {
  const parseThrowing = (error: Error) => () => {
    throw error;
  };

  test("Firefox's InternalError keeps the input literal", () => {
    const parsed = parseOrLiteral(
      syntaxOf("a"),
      DEFAULT_MARKDOWN_LIMITS,
      parseThrowing(namedError("InternalError")),
    );
    expect(isLiteral(parsed, syntaxOf("a"))).toBe(true);
  });

  test("a RangeError keeps the input literal", () => {
    const parsed = parseOrLiteral(
      syntaxOf("b"),
      DEFAULT_MARKDOWN_LIMITS,
      parseThrowing(new RangeError("Maximum call stack size exceeded")),
    );
    expect(isLiteral(parsed, syntaxOf("b"))).toBe(true);
  });

  test("any other error is rethrown", () => {
    const run = () =>
      parseOrLiteral(
        syntaxOf("c"),
        DEFAULT_MARKDOWN_LIMITS,
        parseThrowing(new TypeError("broken")),
      );
    expect(run).toThrow(TypeError);
  });
});

function syntaxOf(label: string): string {
  return `**${label}** [${label}](https://example.com)`;
}
