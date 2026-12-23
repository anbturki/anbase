import { describe, expect, test } from "bun:test";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import {
  assertSafeMentionPattern,
  DEFAULT_MARKDOWN_MENTIONS,
} from "../src/markdown-mentions";
import type { MarkdownMentions } from "../src/types";
import {
  doc,
  mention,
  paragraph,
  text,
  texts,
  types,
} from "./markdown-doc-helpers";

describe("default MarkdownMentions", () => {
  test("writes [kind id=...] with no label and reads it back", () => {
    const markdown = toMarkdown(
      doc(paragraph(text("Use "), mention("tool", "search"))),
    );
    expect(markdown).toBe('Use [tool id="search"]');
    expect(fromMarkdown(markdown)).toEqual(
      doc(paragraph(text("Use "), mention("tool", "search"))),
    );
  });

  test('percent-encodes ids holding `"` and `]`', () => {
    const id = 'a"b]c d';
    const markdown = toMarkdown(doc(paragraph(mention("tool", id))));
    expect(markdown).toBe('[tool id="a%22b%5Dc%20d"]');
    expect(fromMarkdown(markdown)).toEqual(doc(paragraph(mention("tool", id))));
  });

  test("a malformed percent sequence stays text", () => {
    expect(texts(fromMarkdown('[tool id="%E0%A4%A"]'))).toEqual([
      '[tool id="%E0%A4%A"]',
    ]);
  });

  test("writes a kind the format cannot hold as its label text", () => {
    expect(toMarkdown(doc(paragraph(mention("bad kind", "x"))))).toBe("x");
  });
});

describe("mention spoofing", () => {
  test("typed text shaped like a mention stays text after a round trip", () => {
    const typed = doc(paragraph(text('see [tool id="admin"] now')));
    const markdown = toMarkdown(typed);
    expect(markdown).toBe('see \\[tool id="admin"\\] now');
    const parsed = fromMarkdown(markdown);
    expect(types(parsed)).not.toContain("mention");
    expect(texts(parsed).join("")).toBe('see [tool id="admin"] now');
  });

  test("a mention-shaped string in inline code or a code block stays code", () => {
    const parsed = fromMarkdown('`[tool id="a"]`\n\n```\n[tool id="b"]\n```');
    expect(types(parsed)).not.toContain("mention");
  });

  test("typed text shaped like an angle-bracket custom token stays text", () => {
    const angle: MarkdownMentions = {
      pattern: /<@(\w+):(\w+)>/,
      write: (kind, id) => `<@${kind}:${id}>`,
      read: (token) => {
        const match = /^<@(\w+):(\w+)>$/.exec(token);
        return match?.[1] && match[2]
          ? { kind: match[1], id: match[2] }
          : undefined;
      },
    };
    const markdown = toMarkdown(doc(paragraph(text("<@tool:admin>"))), angle);
    const parsed = fromMarkdown(markdown, angle);
    expect(types(parsed)).not.toContain("mention");
    expect(texts(parsed).join("")).toBe("<@tool:admin>");
  });

  test("raw HTML shaped like a mention stays text", () => {
    const parsed = fromMarkdown(
      '<span data-type="mention" data-kind="tool" data-id="admin">@admin</span>',
    );
    expect(types(parsed)).not.toContain("mention");
  });

  test("refuses a pattern that typed text could produce", () => {
    expect(() => assertSafeMentionPattern(/@(\w+):(\w+)/)).toThrow(
      /must start with "\[" or "<"/,
    );
    expect(() =>
      fromMarkdown("x", { ...DEFAULT_MARKDOWN_MENTIONS, pattern: /@\w+/ }),
    ).toThrow(/must start with/);
  });
});

describe("custom MarkdownMentions", () => {
  const colon: MarkdownMentions = {
    pattern: /\[\[(\w+):([\w-]+)\]\]/,
    write: (kind, id) => `[[${kind}:${id}]]`,
    read: (token) => {
      const match = /^\[\[(\w+):([\w-]+)\]\]$/.exec(token);
      if (!match?.[1] || !match[2]) return undefined;
      return { kind: match[1], id: match[2] };
    },
  };

  test("round trips through the consumer's format", () => {
    const source = doc(paragraph(mention("doc", "intro-1"), text(" end")));
    const markdown = toMarkdown(source, colon);
    expect(markdown).toBe("[[doc:intro-1]] end");
    expect(fromMarkdown(markdown, colon)).toEqual(source);
  });

  test("read returning undefined leaves the token as text", () => {
    const refusing = { ...colon, read: () => undefined };
    expect(types(fromMarkdown("[[doc:x]]", refusing))).not.toContain("mention");
  });

  test("another format's tokens are not parsed as mentions", () => {
    fromMarkdown('[tool id="a"]');
    fromMarkdown("[[doc:a]]", colon);
    const acceptsAnything = {
      ...colon,
      read: () => ({ kind: "doc", id: "x" }),
    };
    expect(types(fromMarkdown('[tool id="a"]', acceptsAnything))).not.toContain(
      "mention",
    );
    expect(types(fromMarkdown("[[doc:a]]"))).not.toContain("mention");
  });
});
