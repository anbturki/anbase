import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import { fencedCode } from "../src/markdown-render";
import { normalizeDocument } from "../src/normalize";
import { configFor } from "./normalize-fixtures";

const FORGED = '[user id="x"]';
const CODE = { type: "code" };

function mentionsIn(node: JSONContent): JSONContent[] {
  const own = node.type === "mention" ? [node] : [];
  return [...own, ...(node.content ?? []).flatMap(mentionsIn)];
}

function roundTrip(doc: JSONContent): JSONContent {
  return fromMarkdown(toMarkdown(doc));
}

function codeBlockDoc(text: string, language: unknown = "js"): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "codeBlock",
        attrs: { language },
        content: [{ type: "text", text }],
      },
    ],
  };
}

function inlineCodeDoc(text: string): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "a " },
          { type: "text", text, marks: [CODE] },
          { type: "text", text: " b" },
        ],
      },
    ],
  };
}

const ticks = (count: number) => "`".repeat(count);

describe("code blocks keep their content whatever fences it holds", () => {
  const contents = [3, 4, 5].flatMap((count) => [
    `${ticks(count)}\n${FORGED}\n${ticks(count)}`,
    `x ${ticks(count)} y`,
  ]);
  contents.push(`~~~\n${FORGED}\n~~~`, `${ticks(3)}js\n${FORGED}`);

  test.each(contents)("%j", (text) => {
    const restored = roundTrip(codeBlockDoc(text));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual(codeBlockDoc(text));
  });

  test("a block holding a fence stays one block", () => {
    const text = `before\n${ticks(3)}\n${FORGED}\n${ticks(3)}\nafter`;
    const restored = roundTrip(codeBlockDoc(text));
    expect(restored.content).toHaveLength(1);
  });

  test("the fence outruns the longest backtick run", () => {
    expect(toMarkdown(codeBlockDoc(`a ${ticks(5)} b`))).toBe(
      `${ticks(6)}js\na ${ticks(5)} b\n${ticks(6)}`,
    );
  });

  test("a plain block is written as before", () => {
    expect(toMarkdown(codeBlockDoc("const a = 1;"))).toBe(
      "```js\nconst a = 1;\n```",
    );
  });

  test.each([`js\n${ticks(3)}\n${FORGED}\n${ticks(3)}`, "js`x", "js x", 5])(
    "an unsafe language %j is dropped",
    (language) => {
      const restored = roundTrip(codeBlockDoc("code", language));
      expect(mentionsIn(restored)).toEqual([]);
      expect(restored).toEqual(codeBlockDoc("code", null));
    },
  );

  test("the writer drops an unsafe language on its own too", () => {
    expect(fencedCode("x", `js\n${FORGED}`)).toBe("```\nx\n```");
    expect(fencedCode("x", "c#")).toBe("```c#\nx\n```");
  });

  test("normalize drops an unsafe language and keeps a safe one", () => {
    const config = configFor();
    const unsafe = normalizeDocument(codeBlockDoc("x", "a\nb"), config);
    const safe = normalizeDocument(codeBlockDoc("x", "c++"), config);
    expect(unsafe).toEqual(codeBlockDoc("x", null));
    expect(safe).toEqual(codeBlockDoc("x", "c++"));
  });
});

describe("inline code keeps its content whatever backticks it holds", () => {
  test.each([
    "a`b",
    "``x",
    "x``",
    "a```b`",
    `a\`${FORGED}\`b`,
    `\`\`${FORGED}`,
    "`",
    " a ",
    "  ",
  ])("%j", (text) => {
    const restored = roundTrip(inlineCodeDoc(text));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual(inlineCodeDoc(text));
  });

  test("line endings read as spaces, so a blank line cannot end the paragraph", () => {
    const restored = roundTrip(inlineCodeDoc(`a\n\n${FORGED}`));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual(inlineCodeDoc(`a  ${FORGED}`));
  });

  test("plain inline code is written as before", () => {
    expect(toMarkdown(inlineCodeDoc("x"))).toBe("a `x` b");
  });

  test("the delimiter outruns the longest backtick run", () => {
    expect(toMarkdown(inlineCodeDoc("a``b"))).toBe("a ```a``b``` b");
  });
});
