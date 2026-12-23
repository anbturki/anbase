import { afterEach, describe, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import { MENTION_STATE } from "../src/constants";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_MENTIONS } from "../src/markdown-mentions";
import { mentionTrigger } from "../src/mention-node";
import type { MentionSource } from "../src/types";
import { doc, mention, paragraph, renderEditor, settle } from "./helpers";

afterEach(cleanup);

const docs: MentionSource = {
  kind: "knowledge",
  trigger: "#",
  search: () => [],
  resolve: (id) => (id === "faq" ? { label: "FAQ" } : undefined),
};

function chip(container: HTMLElement): HTMLElement | undefined {
  return (
    container.querySelector<HTMLElement>('[data-slot="mention"]') ?? undefined
  );
}

describe("mention trigger", () => {
  test("a mention loaded from Markdown shows its source's trigger", async () => {
    const markdown = DEFAULT_MARKDOWN_MENTIONS.write("knowledge", "faq");
    const loaded = fromMarkdown(markdown, DEFAULT_MARKDOWN_MENTIONS, {
      mentionKinds: ["knowledge"],
    });
    const { container } = await renderEditor({
      mentionSources: [docs],
      defaultValue: loaded,
    });
    expect(chip(container)?.textContent).toBe("#FAQ");
  });

  test("the live source's trigger wins over a stored one", async () => {
    const stored = {
      type: "mention",
      attrs: { kind: "knowledge", id: "faq", mentionSuggestionChar: "@" },
    };
    const { container } = await renderEditor({
      mentionSources: [docs],
      defaultValue: doc(paragraph(stored)),
    });
    expect(chip(container)?.textContent).toBe("#FAQ");
  });

  test("the stored trigger is used only when the source is missing", () => {
    const attrs = { kind: "gone", id: "x", mentionSuggestionChar: "$" };
    expect(mentionTrigger(attrs)).toBe("$");
    expect(mentionTrigger(attrs, docs)).toBe("#");
  });

  test("with neither a source nor a stored trigger there is no prefix", () => {
    expect(mentionTrigger({ kind: "gone", id: "x" })).toBe("");
  });
});

describe("mention chip classes", () => {
  test("a source's className applies to its kind only, after the shared one", async () => {
    const tools: MentionSource = {
      kind: "tool",
      trigger: "@",
      search: () => [],
    };
    const { container } = await renderEditor({
      mentionSources: [tools, { ...docs, className: "kind-docs text-red-500" }],
      mentionClassName: "chip-shared text-blue-500",
      defaultValue: doc(
        paragraph(mention("tool", "a", "A"), mention("knowledge", "faq")),
      ),
    });
    const [toolChip, docsChip] = [
      ...container.querySelectorAll<HTMLElement>('[data-slot="mention"]'),
    ];
    expect(toolChip?.className).toContain("chip-shared");
    expect(toolChip?.className).not.toContain("kind-docs");
    expect(docsChip?.className).toContain("kind-docs");
    expect(docsChip?.className).toContain("text-red-500");
    expect(docsChip?.className).not.toContain("text-blue-500");
  });

  test("mentionClassName as a function receives the chip's props", async () => {
    const { container } = await renderEditor({
      mentionSources: [docs],
      mentionClassName: (props) => `chip-${props.kind}-${props.state}`,
      defaultValue: doc(paragraph(mention("knowledge", "gone", "Gone"))),
    });
    expect(chip(container)?.className).toContain(
      `chip-knowledge-${MENTION_STATE.missing}`,
    );
  });
});

describe("mention status labels", () => {
  test("the default status text reproduces the parenthesised suffix", async () => {
    const { container } = await renderEditor({
      mentionSources: [docs],
      defaultValue: doc(paragraph(mention("knowledge", "gone", "Gone"))),
    });
    expect(chip(container)?.textContent).toBe("#Gone (missing)");
  });

  test("the label owns the whole status string and receives the shown label", async () => {
    const { container } = await renderEditor({
      mentionSources: [{ ...docs, ready: false }],
      labels: {
        pendingMention: ({ label }) => `, ${label} is loading`,
      },
      defaultValue: doc(paragraph(mention("knowledge", "later", "Later doc"))),
    });
    await settle();
    expect(chip(container)?.dataset.state).toBe(MENTION_STATE.pending);
    expect(chip(container)?.textContent).toBe(
      "#Later doc, Later doc is loading",
    );
  });
});
