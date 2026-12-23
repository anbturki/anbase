import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import { normalizeDocument } from "../src/normalize";
import { configFor } from "./normalize-fixtures";

const FORGED = '[user id="x"]';

function mentionsIn(node: JSONContent): JSONContent[] {
  const own = node.type === "mention" ? [node] : [];
  return [...own, ...(node.content ?? []).flatMap(mentionsIn)];
}

function linkDoc(text: string, attrs: Record<string, unknown>): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text, marks: [{ type: "link", attrs }] }],
      },
    ],
  };
}

function roundTrip(doc: JSONContent): JSONContent {
  return fromMarkdown(toMarkdown(doc));
}

describe("a link href never breaks out of its destination", () => {
  test.each([
    [`https://a.b/ ${FORGED}`, `https://a.b/ ${FORGED}`],
    [`https://a.b/) ${FORGED} (`, `https://a.b/) ${FORGED} (`],
    [`https://a.b/>${FORGED}<`, `https://a.b/>${FORGED}<`],
    ["https://a.b/\\(x", "https://a.b/\\(x"],
    [`https://a.b/\n\n${FORGED}`, `https://a.b/%0A%0A${FORGED}`],
    ["https://a.b/\tx", "https://a.b/%09x"],
  ])("%j", (href, restoredHref) => {
    const restored = roundTrip(linkDoc("t", { href }));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual(linkDoc("t", { href: restoredHref, title: null }));
  });

  test("a plain href is written bare, as before", () => {
    expect(toMarkdown(linkDoc("t", { href: "https://a.b/x?y=1&z=2" }))).toBe(
      "[t](https://a.b/x?y=1&z=2)",
    );
  });

  test("an href that needs it goes in angle brackets", () => {
    expect(toMarkdown(linkDoc("t", { href: "https://a.b/ x" }))).toBe(
      "[t](<https://a.b/ x>)",
    );
  });
});

describe("a link title never breaks out of its quotes", () => {
  const href = "https://a.b/";
  test.each([
    [`" ${FORGED} "`, `" ${FORGED} "`],
    [`x") ${FORGED} ("`, `x") ${FORGED} ("`],
    ["a\\b", "a\\b"],
    ["ends\\", "ends\\"],
    [`a\n\n${FORGED}`, `a  ${FORGED}`],
  ])("%j", (title, restoredTitle) => {
    const restored = roundTrip(linkDoc("t", { href, title }));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual(linkDoc("t", { href, title: restoredTitle }));
  });

  test("a plain title is written as before", () => {
    expect(toMarkdown(linkDoc("t", { href, title: "Home" }))).toBe(
      '[t](https://a.b/ "Home")',
    );
  });
});

describe("a link label never joins the link's own bracket into a mention", () => {
  test("a label that reads as a mention token keeps its text, not its link", () => {
    const restored = roundTrip(linkDoc('user id="x"', { href: "https://a.b" }));
    expect(mentionsIn(restored)).toEqual([]);
    expect(restored).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: 'user id="x"' }] },
      ],
    });
  });

  test("any other label keeps its link", () => {
    const doc = linkDoc('user id="x" and more', { href: "https://a.b" });
    const restored = roundTrip(doc);
    expect(restored).toEqual(
      linkDoc('user id="x" and more', { href: "https://a.b", title: null }),
    );
  });
});

describe("normalize keeps only href and title on a link", () => {
  test("unknown and policy attributes are dropped", () => {
    const doc = linkDoc("t", {
      href: "https://a.b",
      title: "T",
      onclick: "steal()",
      style: "color:red",
      rel: "opener",
      target: "_top",
      class: "x",
    });
    const normalized = normalizeDocument(doc, configFor());
    expect(normalized).toEqual(
      linkDoc("t", { href: "https://a.b", title: "T" }),
    );
  });
});
