import { expect, test } from "bun:test";
import { marked, type Token } from "marked";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import type { MarkdownMentions } from "../src/types";

const LIST = "1. a\n2. b";

function angleMentions(separator: string): MarkdownMentions {
  const body = `<([a-z]+)${separator}([^>\\s]+)>`;
  return {
    pattern: new RegExp(body),
    write: (kind, id) => `<${kind}${separator}${id}>`,
    read: (token) => {
      const [, kind, id] = new RegExp(`^${body}$`).exec(token) ?? [];
      return kind === undefined || id === undefined ? undefined : { kind, id };
    },
  };
}

function tokenTypes(tokens: readonly Token[]): string[] {
  return tokens.flatMap((token) => {
    const nested = "tokens" in token ? (token.tokens ?? []) : [];
    return [token.type, ...tokenTypes(nested)];
  });
}

test("conversions leave marked's global instance untouched", () => {
  const html = marked.parse(LIST);
  const extensions = marked.defaults.extensions;
  fromMarkdown("hi");
  toMarkdown(fromMarkdown(LIST));
  fromMarkdown("hi", angleMentions(":"));
  expect(marked.parse(LIST)).toBe(html);
  expect(marked.defaults.extensions).toBe(extensions);
});

test("mentions still parse through the private instance", () => {
  const hash = angleMentions("#");
  const parsed = fromMarkdown("see <user#ada>", hash);
  expect(parsed.content?.[0]?.content?.[1]).toEqual({
    type: "mention",
    attrs: { kind: "user", id: "ada" },
  });
  expect(tokenTypes(marked.lexer("see <user#ada>"))).not.toContain("mention");
});
