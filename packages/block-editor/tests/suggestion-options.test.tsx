import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  DEFAULT_BLOCK_EDITOR_OPTIONS,
  SUGGESTION_TYPE,
} from "../src/constants";
import { DEFAULT_BLOCK_EDITOR_LABELS } from "../src/label-defaults";
import {
  CLOSED_SUGGESTION,
  createSuggestionStore,
  type SuggestionMenuItem,
} from "../src/suggestion/store";
import { SuggestionMenu } from "../src/suggestion-menu";
import { SuggestionPortal } from "../src/suggestion-portal";
import type { MentionSource } from "../src/types";
import { renderEditor, settle, typeText } from "./helpers";

afterEach(cleanup);

const grouped: SuggestionMenuItem[] = [
  {
    type: SUGGESTION_TYPE.slash,
    item: { id: "a", label: "A", group: "Basic", run: () => {} },
  },
];

function menu(props: Partial<Parameters<typeof SuggestionMenu>[0]> = {}) {
  return render(
    <SuggestionMenu
      listboxId="list"
      label="Blocks"
      items={grouped}
      activeIndex={0}
      loading={false}
      loadingLabel="Loading"
      emptyLabel="No results"
      optionId={(index) => `option-${index}`}
      onActivate={() => {}}
      onChoose={() => {}}
      {...props}
    />,
  );
}

function slot(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
}

describe("suggestion menu parts", () => {
  test("the active option's text colour reads the item token", () => {
    menu();
    expect(slot("suggestion-item")?.className).toContain(
      "aria-selected:text-[color:var(--block-editor-suggestion-item-active-fg,var(--accent-foreground))]",
    );
  });

  test("classNames merge onto the item, group label and status", () => {
    const classNames = {
      item: "px-4",
      groupLabel: "uppercase",
      status: "italic",
    };
    const { rerender } = menu({ classNames });
    expect(slot("suggestion-item")?.className).toContain("px-4");
    expect(slot("suggestion-item")?.className).not.toContain("px-2");
    expect(slot("suggestion-group-label")?.className).toContain("uppercase");
    rerender(
      <SuggestionMenu
        listboxId="list"
        label="Blocks"
        items={[]}
        activeIndex={0}
        loading={false}
        loadingLabel="Loading"
        emptyLabel="No results"
        optionId={(index) => `option-${index}`}
        onActivate={() => {}}
        onChoose={() => {}}
        classNames={classNames}
      />,
    );
    expect(slot("suggestion-status")?.className).toContain("italic");
    expect(slot("suggestion-status")?.getAttribute("role")).toBe("status");
  });
});

describe("suggestion layer", () => {
  test("the floating container copies an RTL editor's direction", async () => {
    const { editor } = await renderEditor({ dir: "rtl" });
    await typeText(editor, "/");
    const layer = slot("suggestion-menu")?.parentElement;
    expect(layer?.getAttribute("dir")).toBe("rtl");
    expect(layer?.className).toBe(
      DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionLayerClassName,
    );
  });

  test("an LTR editor gets an LTR container", async () => {
    const { editor } = await renderEditor({ dir: "ltr" });
    await typeText(editor, "/");
    expect(slot("suggestion-menu")?.parentElement?.getAttribute("dir")).toBe(
      "ltr",
    );
  });

  test("layerClassName replaces the default stacking class", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    render(
      <SuggestionPortal
        store={createSuggestionStore()}
        suggestion={{ ...CLOSED_SUGGESTION, open: true, container }}
        listboxId="list"
        optionId={(index) => `option-${index}`}
        labels={DEFAULT_BLOCK_EDITOR_LABELS}
        dir="auto"
        renderItem={undefined}
        className={undefined}
        layerClassName="z-[60]"
      />,
    );
    expect(container.className).toBe("z-[60]");
    container.remove();
  });
});

describe("suggestion search failure", () => {
  test("a rejected search shows the error label, not an empty result", async () => {
    let fail = true;
    const flaky: MentionSource = {
      kind: "tool",
      trigger: "@",
      search: async () => {
        if (fail) throw new Error("backend down");
        return [];
      },
    };
    const { editor } = await renderEditor({ mentionSources: [flaky] });
    await typeText(editor, "@a");
    await settle(undefined, 5);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe(
      DEFAULT_BLOCK_EDITOR_LABELS.suggestionError,
    );
    expect(status.hasAttribute("data-error")).toBe(true);

    fail = false;
    await typeText(editor, "b");
    await settle(undefined, 5);
    expect(screen.getByRole("status").textContent).toBe(
      DEFAULT_BLOCK_EDITOR_LABELS.noResults,
    );
  });

  test("labels.suggestionError replaces the copy", async () => {
    const broken: MentionSource = {
      kind: "tool",
      trigger: "@",
      search: () => {
        throw new Error("sync failure");
      },
    };
    const { editor } = await renderEditor({
      mentionSources: [broken],
      labels: { suggestionError: "Search is unavailable" },
    });
    await typeText(editor, "@");
    await settle(undefined, 5);
    expect(screen.getByRole("status").textContent).toBe(
      "Search is unavailable",
    );
  });

  test("the store keeps a failure until the next search starts loading", () => {
    const store = createSuggestionStore();
    const container = document.createElement("div");
    store.start({
      owner: "o",
      type: SUGGESTION_TYPE.slash,
      kind: null,
      container,
      choose: () => {},
    });
    store.fail("other");
    expect(store.getSnapshot().error).toBe(false);
    store.fail("o");
    store.update("o", { items: [], loading: false, query: "a" });
    expect(store.getSnapshot().error).toBe(true);
    store.update("o", { items: [], loading: true, query: "ab" });
    expect(store.getSnapshot().error).toBe(false);
  });
});
