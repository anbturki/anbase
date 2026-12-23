"use client";

import { cn } from "@anbase/ui";
import type { MouseEvent } from "react";
import type { SuggestionMenuItem } from "./suggestion/store";
import type { RenderSuggestionItem } from "./suggestion-menu";

const OPTION_CLASSES =
  "flex cursor-default select-none items-start gap-(--control-gap) rounded-sm px-2 py-1.5 outline-hidden aria-selected:bg-[var(--block-editor-suggestion-item-active-bg,var(--accent))] aria-selected:text-[color:var(--block-editor-suggestion-item-active-fg,var(--accent-foreground))]";

const STATUS_CLASSES = "px-2 py-1.5 text-muted-foreground";

export interface SuggestionOptionProps {
  id: string;
  item: SuggestionMenuItem;
  index: number;
  active: boolean;
  className: string | undefined;
  renderItem: RenderSuggestionItem | undefined;
  onActivate: (index: number) => void;
  onChoose: (index: number) => void;
}

function DefaultItem({ item }: { item: SuggestionMenuItem }) {
  const entry = item.item;
  return (
    <>
      {entry.icon !== undefined && (
        <span aria-hidden className="shrink-0">
          {entry.icon}
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{entry.label}</span>
        {entry.description !== undefined && (
          <span className="truncate text-muted-foreground text-xs">
            {entry.description}
          </span>
        )}
      </span>
    </>
  );
}

function keepEditorFocus(event: MouseEvent) {
  event.preventDefault();
}

export function SuggestionOption({
  id,
  item,
  index,
  active,
  className,
  renderItem,
  onActivate,
  onChoose,
}: SuggestionOptionProps) {
  const content = renderItem ? (
    renderItem(item, { active, index })
  ) : (
    <DefaultItem item={item} />
  );
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the editor; the option is reached through aria-activedescendant (APG combobox pattern).
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection is handled by the editor's key handler.
    <div
      id={id}
      role="option"
      aria-selected={active}
      data-slot="suggestion-item"
      className={cn(OPTION_CLASSES, className)}
      onMouseDown={keepEditorFocus}
      onMouseMove={() => onActivate(index)}
      onClick={() => onChoose(index)}
    >
      {content}
    </div>
  );
}

interface SuggestionStatusProps {
  label: string;
  error: boolean;
  className: string | undefined;
}

export function SuggestionStatus({
  label,
  error,
  className,
}: SuggestionStatusProps) {
  return (
    <div
      role="status"
      data-slot="suggestion-status"
      data-error={error ? "" : undefined}
      className={cn(STATUS_CLASSES, className)}
    >
      {label}
    </div>
  );
}
