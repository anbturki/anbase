"use client";

import type { TextDirection } from "@anbase/components";
import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_BLOCK_EDITOR_OPTIONS, SUGGESTION_TYPE } from "./constants";
import type { BlockEditorLabels } from "./label-defaults";
import type { SuggestionSnapshot, SuggestionStore } from "./suggestion/store";
import {
  type RenderSuggestionItem,
  SuggestionMenu,
  type SuggestionMenuClassNames,
} from "./suggestion-menu";

export interface SuggestionPortalProps {
  store: SuggestionStore;
  suggestion: SuggestionSnapshot;
  listboxId: string;
  optionId: (index: number) => string;
  labels: BlockEditorLabels;
  dir: TextDirection;
  renderItem: RenderSuggestionItem | undefined;
  className: string | undefined;
  classNames?: SuggestionMenuClassNames;
  layerClassName?: string;
}

function menuLabel(
  suggestion: SuggestionSnapshot,
  labels: BlockEditorLabels,
): string {
  if (suggestion.type === SUGGESTION_TYPE.slash || suggestion.kind === null) {
    return labels.slashMenu;
  }
  return labels.mentionMenu(suggestion.kind);
}

export function SuggestionPortal({
  store,
  suggestion,
  listboxId,
  optionId,
  labels,
  dir,
  renderItem,
  className,
  classNames,
  layerClassName = DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionLayerClassName,
}: SuggestionPortalProps) {
  // The layer element is Tiptap's floating container, created outside React.
  useLayoutEffect(() => {
    if (suggestion.container !== null) {
      suggestion.container.className = layerClassName;
    }
  }, [suggestion.container, layerClassName]);
  if (!suggestion.open || suggestion.container === null) return null;
  return createPortal(
    <SuggestionMenu
      dir={dir}
      listboxId={listboxId}
      label={menuLabel(suggestion, labels)}
      items={suggestion.items}
      activeIndex={suggestion.activeIndex}
      loading={suggestion.loading}
      loadingLabel={labels.loading}
      emptyLabel={labels.noResults}
      error={suggestion.error}
      errorLabel={labels.suggestionError}
      optionId={optionId}
      onActivate={store.activate}
      onChoose={store.choose}
      renderItem={renderItem}
      className={className}
      classNames={classNames}
    />,
    suggestion.container,
  );
}
