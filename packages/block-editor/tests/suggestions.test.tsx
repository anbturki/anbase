import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BlockEditor } from "../src/block-editor";
import { SUGGESTION_TYPE } from "../src/constants";
import type { MentionSource } from "../src/types";
import {
  doc,
  documentOf,
  paragraph,
  press,
  renderEditor,
  settle,
  text,
  typeText,
} from "./helpers";

afterEach(cleanup);

const tools: MentionSource = {
  kind: "tool",
  trigger: "@",
  search: async (query) =>
    [
      { id: "search", label: "Web search" },
      { id: "mail", label: "Send mail", description: "Email a contact" },
    ].filter((item) => item.label.toLowerCase().includes(query.toLowerCase())),
};

function listbox(): HTMLElement {
  return screen.getByRole("listbox");
}

function optionLabels(): string[] {
  return screen
    .getAllByRole("option")
    .map((option) => option.textContent ?? "");
}

describe("slash menu", () => {
  test("typing the trigger opens a labelled listbox wired to the editor", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/");
    expect(listbox().getAttribute("aria-label")).toBe("Blocks");
    expect(screen.getAllByRole("option")).toHaveLength(9);
    expect(content.getAttribute("aria-controls")).toBe(listbox().id);
    const first = screen.getAllByRole("option")[0];
    expect(first?.getAttribute("aria-selected")).toBe("true");
    expect(content.getAttribute("aria-activedescendant")).toBe(first?.id ?? "");
    expect(content.hasAttribute("aria-expanded")).toBe(false);
  });

  test("arrow keys move the active option and wrap", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/");
    const options = screen.getAllByRole("option");
    await press(content, "ArrowDown");
    expect(content.getAttribute("aria-activedescendant")).toBe(
      options[1]?.id ?? "",
    );
    await press(content, "ArrowUp");
    await press(content, "ArrowUp");
    expect(content.getAttribute("aria-activedescendant")).toBe(
      options.at(-1)?.id ?? "",
    );
  });

  test("Enter runs the active block command and removes the trigger text", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/");
    await press(content, "ArrowDown");
    await press(content, "Enter");
    expect(documentOf(editor)).toEqual(
      doc({ type: "heading", attrs: { level: 1 } }),
    );
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(content.hasAttribute("aria-controls")).toBe(false);
    expect(content.hasAttribute("aria-activedescendant")).toBe(false);
  });

  test("Tab selects like Enter", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/quote");
    await press(content, "Tab");
    expect(documentOf(editor)).toEqual(
      doc({ type: "blockquote", content: [{ type: "paragraph" }] }),
    );
  });

  test("Escape closes the menu and keeps the typed text", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/he");
    await press(content, "Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(editor.getText()).toBe("/he");
  });

  test("Enter during IME composition is left to the editor", async () => {
    const { editor, content } = await renderEditor();
    await typeText(editor, "/");
    await press(content, "ArrowDown");
    await press(content, "Enter", { isComposing: true });
    const types = (editor.getJSON().content ?? []).map((node) => node.type);
    expect(types).not.toContain("heading");
    expect(editor.getText()).toContain("/");
  });

  test("the query filters and an empty result says so", async () => {
    const { editor } = await renderEditor();
    await typeText(editor, "/quo");
    expect(optionLabels()).toEqual(["QuoteA quotation"]);
    await typeText(editor, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toBe("No results");
  });

  test("a mouse click chooses an option without moving focus out", async () => {
    const { editor } = await renderEditor();
    await typeText(editor, "/");
    const divider = screen.getByRole("option", { name: /Divider/ });
    const mouseDown = fireEvent.mouseDown(divider);
    expect(mouseDown).toBe(false);
    await settle(() => fireEvent.click(divider));
    expect(documentOf(editor).content?.[0]).toEqual({ type: "horizontalRule" });
  });

  test("slashItems can extend the defaults, with groups and keywords", async () => {
    const run = mock();
    const { editor, content } = await renderEditor({
      slashItems: (defaults) => [
        ...defaults,
        {
          id: "callout",
          label: "Callout",
          group: "Custom",
          keywords: ["note"],
          run,
        },
      ],
    });
    await typeText(editor, "/note");
    const group = screen.getByRole("group", { name: "Custom" });
    expect(group.querySelectorAll('[role="option"]')).toHaveLength(1);
    await press(content, "Enter");
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("a custom slash trigger", async () => {
    const { editor } = await renderEditor({ slashTrigger: ">" });
    await typeText(editor, "/");
    expect(screen.queryByRole("listbox")).toBeNull();
    await typeText(editor, " >");
    expect(screen.getByRole("listbox")).not.toBeNull();
  });

  test("no menu opens in a code block or a read-only editor", async () => {
    const code = await renderEditor({
      defaultValue: doc({ type: "codeBlock", content: [text("x")] }),
    });
    await typeText(code.editor, " /");
    expect(screen.queryByRole("listbox")).toBeNull();
    code.unmount();

    const readOnly = await renderEditor({ readOnly: true });
    await typeText(readOnly.editor, "/");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("renderSuggestionItem replaces the option content", async () => {
    const { editor } = await renderEditor({
      renderSuggestionItem: (item, state) => (
        <span data-testid="custom">
          {item.type === SUGGESTION_TYPE.slash ? item.item.id : "?"}
          {state.active ? "*" : ""}
        </span>
      ),
    });
    await typeText(editor, "/div");
    expect(screen.getByTestId("custom").textContent).toBe("divider*");
  });
});

describe("mention menu", () => {
  test("the trigger searches the source and Enter inserts a typed mention", async () => {
    const { editor, content } = await renderEditor({ mentionSources: [tools] });
    await typeText(editor, "@se");
    await settle(undefined, 5);
    expect(listbox().getAttribute("aria-label")).toBe("Mention tool");
    expect(optionLabels()).toEqual(["Web search", "Send mailEmail a contact"]);
    await press(content, "ArrowDown");
    await press(content, "Enter");
    expect(documentOf(editor)).toEqual(
      doc(
        paragraph(
          {
            type: "mention",
            attrs: {
              id: "mail",
              label: "Send mail",
              kind: "tool",
              mentionSuggestionChar: "@",
            },
          },
          text(" "),
        ),
      ),
    );
  });

  test("the search receives an abort signal", async () => {
    const search = mock(
      async (_query: string, context: { signal: AbortSignal }) => {
        expect(context.signal).toBeInstanceOf(AbortSignal);
        return [];
      },
    );
    const { editor } = await renderEditor({
      mentionSources: [{ ...tools, search }],
    });
    await typeText(editor, "@a");
    await settle(undefined, 5);
    expect(search).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("No results");
  });

  test("each source opens on its own trigger", async () => {
    const docs: MentionSource = {
      kind: "knowledge",
      trigger: "#",
      search: () => [{ id: "faq", label: "FAQ" }],
    };
    const { editor } = await renderEditor({ mentionSources: [tools, docs] });
    await typeText(editor, "#");
    await settle(undefined, 5);
    expect(listbox().getAttribute("aria-label")).toBe("Mention knowledge");
    expect(optionLabels()).toEqual(["FAQ"]);
  });
});

describe("developer errors", () => {
  function renderSources(sources: MentionSource[], slashTrigger?: string) {
    return () =>
      render(
        <BlockEditor mentionSources={sources} slashTrigger={slashTrigger} />,
      );
  }

  test("a mention trigger equal to the slash trigger throws", () => {
    expect(renderSources([{ ...tools, trigger: "/" }])).toThrow(
      /uses the slash trigger/,
    );
  });

  test("the same trigger or kind twice throws", () => {
    expect(renderSources([tools, { ...tools, kind: "other" }])).toThrow(
      /share the trigger "@"/,
    );
    expect(renderSources([tools, { ...tools, trigger: "#" }])).toThrow(
      /share the kind "tool"/,
    );
  });

  test("the slash trigger is free when the slash menu is off", () => {
    expect(() =>
      render(
        <BlockEditor
          slash={false}
          mentionSources={[{ ...tools, trigger: "/" }]}
        />,
      ),
    ).not.toThrow();
  });
});
