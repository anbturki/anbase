import { afterEach, describe, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import { MENTION_STATE } from "../src/constants";
import type { MentionSource } from "../src/types";
import {
  doc,
  documentOf,
  mention,
  paragraph,
  renderEditor,
  settle,
} from "./helpers";

afterEach(cleanup);

const catalogue: Record<string, string> = { search: "Web search" };

function tools(overrides: Partial<MentionSource> = {}): MentionSource {
  return {
    kind: "tool",
    trigger: "@",
    search: () => [],
    resolve: (id) => {
      const label = catalogue[id];
      return label === undefined ? undefined : { label };
    },
    ...overrides,
  };
}

function chips(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-slot="mention"]')];
}

describe("mention chips", () => {
  test("a resolved id shows the current label, not the stored one", async () => {
    const { container } = await renderEditor({
      mentionSources: [tools()],
      defaultValue: doc(paragraph(mention("tool", "search", "Old name"))),
    });
    const [chip] = chips(container);
    expect(chip?.dataset.state).toBe(MENTION_STATE.resolved);
    expect(chip?.dataset.kind).toBe("tool");
    expect(chip?.textContent).toBe("@Web search");
  });

  test("each chip is bidi-isolated with its own direction, so the trigger stays first", async () => {
    const { container } = await renderEditor({
      dir: "rtl",
      mentionSources: [tools()],
      defaultValue: doc(paragraph(mention("tool", "search"))),
    });
    const [chip] = chips(container);
    expect(chip?.getAttribute("dir")).toBe("auto");
    expect(chip?.textContent).toBe("@Web search");
  });

  test("copied mention HTML is bidi-isolated like the chip", async () => {
    const { editor } = await renderEditor({
      mentionSources: [tools()],
      defaultValue: doc(paragraph(mention("tool", "search"))),
    });
    const html = new DOMParser().parseFromString(editor.getHTML(), "text/html");
    const span = html.querySelector('span[data-type="mention"]');
    expect(span?.getAttribute("dir")).toBe("auto");
  });

  test("resolve returning undefined marks the chip missing, not only by colour", async () => {
    const { container } = await renderEditor({
      mentionSources: [tools()],
      defaultValue: doc(paragraph(mention("tool", "deleted", "Removed tool"))),
    });
    const [chip] = chips(container);
    expect(chip?.dataset.state).toBe(MENTION_STATE.missing);
    expect(chip?.textContent).toBe("@Removed tool (missing)");
    expect(chip?.classList.contains("border-dashed")).toBe(true);
    expect(chip?.classList.contains("line-through")).toBe(true);
  });

  test("while the source is not ready, an unknown id is pending, then settles", async () => {
    const source = tools({ ready: false, resolve: () => undefined });
    const { container, rerender } = await renderEditor({
      mentionSources: [source],
      defaultValue: doc(paragraph(mention("tool", "late"))),
    });
    expect(chips(container)[0]?.dataset.state).toBe(MENTION_STATE.pending);
    expect(chips(container)[0]?.textContent).toBe("@late (loading)");

    rerender({
      mentionSources: [
        tools({ ready: true, resolve: () => ({ label: "Late tool" }) }),
      ],
    });
    await settle();
    expect(chips(container)[0]?.dataset.state).toBe(MENTION_STATE.resolved);
    expect(chips(container)[0]?.textContent).toBe("@Late tool");
  });

  test("a new resolve re-renders every chip without touching the document", async () => {
    const { container, rerender, editor } = await renderEditor({
      mentionSources: [tools({ resolve: () => ({ label: "One" }) })],
      defaultValue: doc(paragraph(mention("tool", "x"))),
    });
    const before = editor.getJSON();
    rerender({
      mentionSources: [tools({ resolve: () => ({ label: "Two" }) })],
    });
    await settle();
    expect(chips(container)[0]?.textContent).toBe("@Two");
    expect(documentOf(editor)).toEqual(before);
  });

  test("without resolve the stored label is shown as resolved", async () => {
    const { container } = await renderEditor({
      mentionSources: [tools({ resolve: undefined })],
      defaultValue: doc(paragraph(mention("tool", "x", "Stored"))),
    });
    expect(chips(container)[0]?.dataset.state).toBe(MENTION_STATE.resolved);
    expect(chips(container)[0]?.textContent).toBe("@Stored");
  });

  test("a kind with no source is missing", async () => {
    const { container } = await renderEditor({
      defaultValue: doc(paragraph(mention("tool", "x"))),
    });
    expect(chips(container)[0]?.dataset.state).toBe(MENTION_STATE.missing);
  });

  test("labels, renderMention and mentionClassName customise the chip", async () => {
    const { container, rerender } = await renderEditor({
      mentionSources: [tools()],
      labels: { missingMention: ({ kind }) => ` (${kind} deleted)` },
      mentionClassName: "chip-extra",
      defaultValue: doc(paragraph(mention("tool", "gone", "Gone"))),
    });
    expect(chips(container)[0]?.textContent).toBe("@Gone (tool deleted)");
    expect(chips(container)[0]?.classList.contains("chip-extra")).toBe(true);

    rerender({
      mentionSources: [tools()],
      renderMention: (props) => `${props.kind}:${props.id}:${props.state}`,
    });
    await settle();
    expect(chips(container)[0]?.textContent).toBe("tool:gone:missing");
  });

  test("pasted mention HTML keeps only kinds the editor has a source for", async () => {
    const { editor } = await renderEditor({ mentionSources: [tools()] });
    await settle(() => {
      editor.commands.focus();
      editor.view.pasteHTML(
        '<p><span data-type="mention" data-kind="tool" data-id="search">@s</span> <span data-type="mention" data-kind="secret" data-id="x">@x</span></p>',
      );
    });
    const mentions = (documentOf(editor).content?.[0]?.content ?? []).filter(
      (node) => node.type === "mention",
    );
    expect(mentions.map((node) => node.attrs?.kind)).toEqual(["tool"]);
    expect(editor.getText()).toContain("@x");
  });
});
