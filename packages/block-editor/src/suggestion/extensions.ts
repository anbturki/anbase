import type { Middleware } from "@floating-ui/dom";
import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import {
  Suggestion,
  type SuggestionOptions,
  type SuggestionPlacement,
} from "@tiptap/suggestion";
import { SUGGESTION_TYPE } from "../constants";
import type { MentionInsert } from "../mention-node";
import { filterSlashItems } from "../slash-items";
import type { MentionItem, MentionSource, SlashItem } from "../types";
import { suggestionRenderer } from "./renderer";
import type { SuggestionMenuItem, SuggestionStore } from "./store";

const SLASH_EXTENSION_NAME = "slashCommand";

export interface SuggestionPosition {
  placement: SuggestionPlacement;
  offset: number;
  container: HTMLElement | string | undefined;
  middleware: Middleware[] | undefined;
}

function positionOptions(position: SuggestionPosition) {
  return {
    placement: position.placement,
    offset: { mainAxis: position.offset },
    container: position.container,
    floatingUi: { middleware: position.middleware },
  };
}

export function mentionOwner(kind: string): string {
  return `${SUGGESTION_TYPE.mention}:${kind}`;
}

export interface SlashConfig {
  store: SuggestionStore;
  trigger: string;
  getItems: () => readonly SlashItem[];
  position: SuggestionPosition;
}

export function createSlashExtension(config: SlashConfig) {
  const render = suggestionRenderer<SlashItem, SlashItem>({
    store: config.store,
    owner: SUGGESTION_TYPE.slash,
    type: SUGGESTION_TYPE.slash,
    kind: null,
    toMenuItem: (item) => ({ type: SUGGESTION_TYPE.slash, item }),
    toSelected: (entry) =>
      entry.type === SUGGESTION_TYPE.slash ? entry.item : undefined,
  });
  return Extension.create({
    name: SLASH_EXTENSION_NAME,
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          char: config.trigger,
          pluginKey: new PluginKey(SLASH_EXTENSION_NAME),
          allow: ({ state, range }) =>
            !state.doc.resolve(range.from).parent.type.spec.code,
          items: ({ query }) => filterSlashItems(config.getItems(), query),
          command: ({ editor, range, props }) => props.run({ editor, range }),
          render,
          ...positionOptions(config.position),
        }),
      ];
    },
  });
}

export interface MentionSuggestionConfig {
  store: SuggestionStore;
  source: Pick<MentionSource, "kind" | "trigger">;
  getSource: (kind: string) => MentionSource | undefined;
  minQueryLength: number;
  debounceMs: number;
  position: SuggestionPosition;
}

function mentionEntry(kind: string, item: MentionItem): SuggestionMenuItem {
  return { type: SUGGESTION_TYPE.mention, kind, item };
}

export function mentionSuggestion(
  config: MentionSuggestionConfig,
): Omit<SuggestionOptions<MentionItem, MentionInsert>, "editor"> {
  const { kind, trigger } = config.source;
  return {
    char: trigger,
    pluginKey: new PluginKey(mentionOwner(kind)),
    minQueryLength: config.minQueryLength,
    debounce: config.debounceMs,
    items: async ({ query, signal }) => {
      try {
        const found = await config.getSource(kind)?.search(query, { signal });
        return [...(found ?? [])];
      } catch (error) {
        // Tiptap reports a rejection to the renderer as an empty, settled
        // result, so the failure is recorded here before it is rethrown.
        if (!signal.aborted) config.store.fail(mentionOwner(kind));
        throw error;
      }
    },
    render: suggestionRenderer<MentionItem, MentionInsert>({
      store: config.store,
      owner: mentionOwner(kind),
      type: SUGGESTION_TYPE.mention,
      kind,
      toMenuItem: (item) => mentionEntry(kind, item),
      toSelected: (entry) =>
        entry.type === SUGGESTION_TYPE.mention
          ? { id: entry.item.id, label: entry.item.label, kind }
          : undefined,
    }),
    ...positionOptions(config.position),
  };
}
