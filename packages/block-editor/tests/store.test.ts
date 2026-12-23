import { describe, expect, mock, test } from "bun:test";
import { SUGGESTION_TYPE } from "../src/constants";
import {
  CLOSED_SUGGESTION,
  createSuggestionStore,
  type SuggestionMenuItem,
} from "../src/suggestion/store";

const item = (id: string): SuggestionMenuItem => ({
  type: SUGGESTION_TYPE.slash,
  item: { id, label: id, run: mock() },
});

function openStore(choose = mock()) {
  const store = createSuggestionStore();
  store.start({
    owner: "a",
    type: SUGGESTION_TYPE.slash,
    kind: null,
    container: document.createElement("div"),
    choose,
  });
  store.update("a", {
    items: [item("x"), item("y")],
    loading: false,
    query: "",
  });
  return { store, choose };
}

const key = (name: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key: name, ...init });

describe("suggestion store", () => {
  test("ignores keys while an IME composes", () => {
    const { store, choose } = openStore();
    expect(store.handleKey("a", key("Enter", { isComposing: true }))).toBe(
      false,
    );
    expect(choose).not.toHaveBeenCalled();
  });

  test("only the session owner can update, steer or close it", () => {
    const { store } = openStore();
    store.update("b", { items: [], loading: true, query: "z" });
    expect(store.getSnapshot().items).toHaveLength(2);
    expect(store.handleKey("b", key("ArrowDown"))).toBe(false);
    store.exit("b");
    expect(store.getSnapshot().open).toBe(true);
    store.exit("a");
    expect(store.getSnapshot()).toBe(CLOSED_SUGGESTION);
  });

  test("a new query resets the active option; the same query clamps it", () => {
    const { store } = openStore();
    store.handleKey("a", key("ArrowDown"));
    store.update("a", { items: [item("x")], loading: false, query: "" });
    expect(store.getSnapshot().activeIndex).toBe(0);
    store.update("a", {
      items: [item("x"), item("y")],
      loading: false,
      query: "",
    });
    store.handleKey("a", key("ArrowDown"));
    store.update("a", {
      items: [item("x"), item("y")],
      loading: false,
      query: "q",
    });
    expect(store.getSnapshot().activeIndex).toBe(0);
  });

  test("Enter with no items is left to the editor", () => {
    const { store, choose } = openStore();
    store.update("a", { items: [], loading: false, query: "zz" });
    expect(store.handleKey("a", key("Enter"))).toBe(false);
    expect(choose).not.toHaveBeenCalled();
  });
});
