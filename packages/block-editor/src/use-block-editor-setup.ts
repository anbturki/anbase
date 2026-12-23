import { useMemo } from "react";
import {
  type BlockEditorSetupProps,
  slashItemsFor,
} from "./block-editor-props";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "./constants";
import { contentAttributes } from "./content-attributes";
import { resolveLabels } from "./labels";
import { openInWindow } from "./link-click";
import { createBlockSlashItems } from "./slash-items";
import type { MentionSource } from "./types";
import { useEditorExtensions } from "./use-editor-extensions";
import { useEditorGetters } from "./use-editor-getters";
import { useNormalize } from "./use-normalize";
import { useSuggestionState } from "./use-suggestion-state";

const NO_SOURCES: readonly MentionSource[] = [];

// Resolves every editor option to what the editor is built from; the props
// left over belong on the root element.
export function useBlockEditorSetup({
  readOnly = DEFAULT_BLOCK_EDITOR_OPTIONS.readOnly,
  dir = DEFAULT_BLOCK_EDITOR_OPTIONS.dir,
  blocks = DEFAULT_BLOCK_EDITOR_OPTIONS.blocks,
  marks = DEFAULT_BLOCK_EDITOR_OPTIONS.marks,
  slash = DEFAULT_BLOCK_EDITOR_OPTIONS.slash,
  slashTrigger = DEFAULT_BLOCK_EDITOR_OPTIONS.slashTrigger,
  slashItems,
  mentionSources = NO_SOURCES,
  mentionDebounceMs = DEFAULT_BLOCK_EDITOR_OPTIONS.mentionDebounceMs,
  mentionMinQueryLength = DEFAULT_BLOCK_EDITOR_OPTIONS.mentionMinQueryLength,
  suggestionPlacement = DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionPlacement,
  suggestionOffset = DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionOffset,
  suggestionContainer,
  suggestionMiddleware,
  linkProtocols = DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
  relativeLinks = DEFAULT_BLOCK_EDITOR_OPTIONS.relativeLinks,
  linkRel = DEFAULT_BLOCK_EDITOR_OPTIONS.linkRel,
  linkTarget = DEFAULT_BLOCK_EDITOR_OPTIONS.linkTarget,
  openLinksOnClick = DEFAULT_BLOCK_EDITOR_OPTIONS.openLinksOnClick,
  onOpenLink,
  maxDepth = DEFAULT_BLOCK_EDITOR_OPTIONS.maxDepth,
  extensions,
  labels: labelsInput,
  contentClassName,
  contentProps,
  ...rootProps
}: BlockEditorSetupProps) {
  const suggestionState = useSuggestionState();
  const { suggestion, listboxId, optionId } = suggestionState;
  const labels = useMemo(() => resolveLabels(labelsInput), [labelsInput]);
  const activeSlashTrigger = slash ? slashTrigger : null;

  const links = useMemo(
    () => ({
      protocols: linkProtocols,
      relativeLinks,
      rel: linkRel,
      target: linkTarget,
      openOnClick: openLinksOnClick,
    }),
    [linkProtocols, relativeLinks, linkRel, linkTarget, openLinksOnClick],
  );
  const slashItemList = useMemo(
    () =>
      slashItemsFor(slashItems, createBlockSlashItems(blocks, labels.blocks)),
    [slashItems, blocks, labels],
  );
  const sourcesByKind = useMemo(
    () => new Map(mentionSources.map((source) => [source.kind, source])),
    [mentionSources],
  );
  const activeOptionId =
    suggestion.open && suggestion.items.length
      ? optionId(suggestion.activeIndex)
      : null;
  const attributes = contentAttributes({
    labels,
    readOnly,
    dir,
    className: contentClassName,
    contentProps,
    hasPopup: activeSlashTrigger !== null || mentionSources.length > 0,
    listboxId: suggestion.open ? listboxId : null,
    activeOptionId,
  });
  const openLink = useMemo(
    () => onOpenLink ?? openInWindow(linkRel),
    [onOpenLink, linkRel],
  );
  const getters = useEditorGetters({
    slashItems: slashItemList,
    sources: sourcesByKind,
    labels,
    attributes,
    dir,
    slashTrigger: activeSlashTrigger,
    openLink,
  });
  const editorExtensions = useEditorExtensions({
    store: suggestionState.store,
    blocks,
    marks,
    links,
    slashTrigger: activeSlashTrigger,
    mentionSources,
    mentionDebounceMs,
    mentionMinQueryLength,
    position: {
      placement: suggestionPlacement,
      offset: suggestionOffset,
      container: suggestionContainer,
      middleware: suggestionMiddleware,
    },
    extensions,
    ...getters,
  });
  const normalize = useNormalize({
    extensions: editorExtensions,
    blocks,
    marks,
    links,
    maxDepth,
    sources: sourcesByKind,
  });

  return {
    rootProps,
    readOnly,
    dir,
    labels,
    normalize,
    sourcesByKind,
    suggestionState,
    editorExtensions,
    attributesKey: JSON.stringify(attributes),
  };
}
