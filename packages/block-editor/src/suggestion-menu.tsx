"use client";

import { POPOVER_SURFACE_CLASSES } from "@anbase/components";
import { cn } from "@anbase/ui";
import { type ComponentProps, Fragment, type ReactNode } from "react";
import { DEFAULT_BLOCK_EDITOR_LABELS } from "./label-defaults";
import {
  consecutiveGroups,
  type ItemRun,
  statusLabel,
} from "./suggestion/menu-model";
import type { SuggestionMenuItem } from "./suggestion/store";
import { SuggestionOption, SuggestionStatus } from "./suggestion-parts";

export interface SuggestionItemState {
  active: boolean;
  index: number;
}

export type RenderSuggestionItem = (
  item: SuggestionMenuItem,
  state: SuggestionItemState,
) => ReactNode;

export interface SuggestionMenuClassNames {
  item?: string;
  groupLabel?: string;
  status?: string;
}

export interface SuggestionMenuProps
  extends Omit<ComponentProps<"div">, "children" | "onSelect"> {
  listboxId: string;
  label: string;
  items: readonly SuggestionMenuItem[];
  activeIndex: number;
  loading: boolean;
  loadingLabel: string;
  emptyLabel: string;
  error?: boolean;
  errorLabel?: string;
  classNames?: SuggestionMenuClassNames;
  optionId: (index: number) => string;
  onActivate: (index: number) => void;
  onChoose: (index: number) => void;
  renderItem?: RenderSuggestionItem;
}

export const SUGGESTION_MENU_CLASSES =
  "w-[var(--block-editor-suggestion-width,16rem)] max-h-[var(--block-editor-suggestion-max-height,20rem)] overflow-y-auto p-1 text-sm";

const GROUP_LABEL_CLASSES =
  "px-2 py-1.5 font-medium text-muted-foreground text-xs";

function itemKey(item: SuggestionMenuItem, index: number): string {
  return `${index}:${item.item.id}`;
}

export function SuggestionMenu({
  listboxId,
  label,
  items,
  activeIndex,
  loading,
  loadingLabel,
  emptyLabel,
  error = false,
  errorLabel = DEFAULT_BLOCK_EDITOR_LABELS.suggestionError,
  classNames,
  optionId,
  onActivate,
  onChoose,
  renderItem,
  className,
  ...props
}: SuggestionMenuProps) {
  const renderOption = (item: SuggestionMenuItem, index: number) => (
    <SuggestionOption
      key={itemKey(item, index)}
      id={optionId(index)}
      item={item}
      index={index}
      active={index === activeIndex}
      className={classNames?.item}
      renderItem={renderItem}
      onActivate={onActivate}
      onChoose={onChoose}
    />
  );
  const status = statusLabel({
    loading,
    error,
    loadingLabel,
    emptyLabel,
    errorLabel,
  });
  const renderRun = (run: ItemRun) => {
    const options = run.entries.map(({ item, index }) =>
      renderOption(item, index),
    );
    const headingId = `${listboxId}-group-${run.entries[0]?.index ?? 0}`;
    if (run.group === undefined) {
      return <Fragment key={headingId}>{options}</Fragment>;
    }
    return (
      // biome-ignore lint/a11y/useSemanticElements: a listbox may only own options and groups of options; a fieldset would put a form group inside it.
      <div key={headingId} role="group" aria-labelledby={headingId}>
        <div
          id={headingId}
          role="presentation"
          data-slot="suggestion-group-label"
          className={cn(GROUP_LABEL_CLASSES, classNames?.groupLabel)}
        >
          {run.group}
        </div>
        {options}
      </div>
    );
  };
  const menuClasses = cn(
    POPOVER_SURFACE_CLASSES,
    SUGGESTION_MENU_CLASSES,
    className,
  );
  return (
    <div data-slot="suggestion-menu" className={menuClasses} {...props}>
      <div id={listboxId} role="listbox" aria-label={label}>
        {consecutiveGroups(items).map(renderRun)}
      </div>
      {!items.length && (
        <SuggestionStatus
          label={status}
          error={error}
          className={classNames?.status}
        />
      )}
    </div>
  );
}
