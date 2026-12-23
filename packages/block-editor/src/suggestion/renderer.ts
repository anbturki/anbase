import { TEXT_DIRECTION } from "@anbase/components";
import type { Editor } from "@tiptap/core";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import type { SuggestionType } from "../constants";
import type { SuggestionMenuItem, SuggestionStore } from "./store";

// floating-ui reads the floating element's computed `direction` to place
// start/end, and the menu mounts outside the editor, so it copies the
// editor's resolved direction rather than inheriting the page's.
function editorDirection(editor: Editor): string {
  const { rtl, ltr } = TEXT_DIRECTION;
  const declared = editor.view.dom.dir;
  if (declared === rtl || declared === ltr) return declared;
  return getComputedStyle(editor.view.dom).direction === rtl ? rtl : ltr;
}

export interface RendererConfig<I, S> {
  store: SuggestionStore;
  owner: string;
  type: SuggestionType;
  kind: string | null;
  toMenuItem: (item: I) => SuggestionMenuItem;
  toSelected: (item: SuggestionMenuItem) => S | undefined;
}

export function suggestionRenderer<I, S>(
  config: RendererConfig<I, S>,
): NonNullable<SuggestionOptions<I, S>["render"]> {
  const { store, owner } = config;
  return () => {
    let latest: SuggestionProps<I, S> | null = null;
    let unmount: (() => void) | null = null;

    const publish = (props: SuggestionProps<I, S>) => {
      latest = props;
      store.update(owner, {
        items: props.items.map(config.toMenuItem),
        loading: props.loading,
        query: props.query,
      });
    };

    const choose = (item: SuggestionMenuItem) => {
      const selected = config.toSelected(item);
      if (latest === null || selected === undefined) return;
      latest.command(selected);
    };

    return {
      onStart: (props) => {
        const container = document.createElement("div");
        container.dir = editorDirection(props.editor);
        unmount = props.mount(container);
        store.start({
          owner,
          type: config.type,
          kind: config.kind,
          container,
          choose,
        });
        publish(props);
      },
      onUpdate: publish,
      onExit: () => {
        unmount?.();
        unmount = null;
        latest = null;
        store.exit(owner);
      },
      onKeyDown: ({ event }) => store.handleKey(owner, event),
    };
  };
}
