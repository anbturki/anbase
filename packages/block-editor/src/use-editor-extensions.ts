import type { TextDirection } from "@anbase/components";
import type { Extensions } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { useMemo } from "react";
import { type BlockKind, INLINE_MARK, type InlineMark } from "./constants";
import { createEditorAttributes } from "./editor-attributes";
import { type BlockEditorOpenLink, createLinkClick } from "./link-click";
import { mentionNodeView } from "./mention-chip";
import { createMentionNode } from "./mention-node";
import { createSchemaExtensions, type LinkConfig } from "./schema";
import {
  createSlashExtension,
  mentionSuggestion,
  type SuggestionPosition,
} from "./suggestion/extensions";
import type { SuggestionStore } from "./suggestion/store";
import type { MentionSource, SlashItem } from "./types";
import { assertMentionSources } from "./validate";

export interface EditorExtensionsConfig {
  store: SuggestionStore;
  blocks: readonly BlockKind[];
  marks: readonly InlineMark[];
  links: LinkConfig;
  slashTrigger: string | null;
  mentionSources: readonly MentionSource[];
  mentionDebounceMs: number;
  mentionMinQueryLength: number;
  position: SuggestionPosition;
  extensions: Extensions | undefined;
  getSlashItems: () => readonly SlashItem[];
  getSource: (kind: string) => MentionSource | undefined;
  getPlaceholder: () => string;
  getAttributes: () => Record<string, string>;
  getDirection: () => TextDirection;
  getOpenLink: () => BlockEditorOpenLink;
}

function linkClickExtensions(config: EditorExtensionsConfig): Extensions {
  const hasLinks = config.marks.includes(INLINE_MARK.link);
  if (!hasLinks || !config.links.openOnClick) return [];
  return [createLinkClick(config)];
}

function sourceShape(source: MentionSource) {
  return [
    source.kind,
    source.trigger,
    source.minQueryLength,
    source.debounceMs,
  ];
}

// The editor is recreated only when the schema or the suggestion wiring
// changes; callbacks and copy are read through the getters on every use.
export function useEditorExtensions(
  config: EditorExtensionsConfig,
): Extensions {
  const shapeKey = JSON.stringify([
    config.blocks,
    config.marks,
    config.links,
    config.slashTrigger,
    config.mentionSources.map(sourceShape),
    config.mentionDebounceMs,
    config.mentionMinQueryLength,
    config.position.placement,
    config.position.offset,
  ]);
  const { container, middleware } = config.position;
  const extra = config.extensions;

  // biome-ignore lint/correctness/useExhaustiveDependencies: shapeKey stands for every serialisable field of config; the getters and store are stable for the component's life.
  return useMemo(() => {
    assertMentionSources(config.mentionSources, config.slashTrigger);
    const position = { ...config.position, container, middleware };
    const suggestions = config.mentionSources.map((source) =>
      mentionSuggestion({
        store: config.store,
        source,
        getSource: config.getSource,
        minQueryLength: source.minQueryLength ?? config.mentionMinQueryLength,
        debounceMs: source.debounceMs ?? config.mentionDebounceMs,
        position,
      }),
    );
    const extensions: Extensions = [
      ...createSchemaExtensions({
        ...config,
        links: { ...config.links, openOnClick: false },
      }),
      ...linkClickExtensions(config),
      createMentionNode({
        suggestions,
        nodeView: mentionNodeView,
        acceptsPastedKind: (kind) => config.getSource(kind) !== undefined,
      }),
      Placeholder.configure({ placeholder: config.getPlaceholder }),
      createEditorAttributes(config),
    ];
    if (config.slashTrigger !== null) {
      extensions.push(
        createSlashExtension({
          store: config.store,
          trigger: config.slashTrigger,
          getItems: config.getSlashItems,
          position,
        }),
      );
    }
    return [...extensions, ...(extra ?? [])];
  }, [shapeKey, container, middleware, extra]);
}
