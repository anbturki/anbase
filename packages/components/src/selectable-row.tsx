import { cn } from "@anbase/ui";
import type { ReactNode } from "react";
import {
  SELECTABLE_FOCUS_CLASSES,
  selectedAccentClassName,
  selectedAttributes,
} from "./lib/selectable";

export interface SelectableRowProps {
  selected: boolean;
  onClick(): void;
  title: ReactNode;
  trailing?: ReactNode;
  meta?: ReactNode;
  className?: string;
}

export function SelectableRow({
  selected,
  onClick,
  title,
  trailing,
  meta,
  className,
}: SelectableRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...selectedAttributes(selected)}
      className={cn(
        "flex w-full flex-col gap-1.5 border-b px-3 py-2.5 text-left transition-colors hover:bg-accent",
        selectedAccentClassName("left"),
        SELECTABLE_FOCUS_CLASSES,
        className,
      )}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-medium text-foreground text-sm">
          {title}
        </span>
        {trailing !== undefined && (
          <span className="ml-auto shrink-0 text-muted-foreground text-xs">
            {trailing}
          </span>
        )}
      </span>
      {meta !== undefined && (
        <span className="flex w-full min-w-0 items-center gap-2 text-muted-foreground text-xs">
          {meta}
        </span>
      )}
    </button>
  );
}
