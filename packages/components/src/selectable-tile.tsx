import { cn } from "@anbase/ui";
import type { ReactNode } from "react";
import {
  type AccentSide,
  SELECTABLE_FOCUS_CLASSES,
  selectedAccentClassName,
  selectedAttributes,
} from "./lib/selectable";

export interface SelectableTileProps {
  selected: boolean;
  onClick(): void;
  children: ReactNode;
  accentSide?: AccentSide;
  className?: string;
}

export function SelectableTile({
  selected,
  onClick,
  children,
  accentSide = "left",
  className,
}: SelectableTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...selectedAttributes(selected)}
      className={cn(
        "flex w-full items-center gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-accent",
        selectedAccentClassName(accentSide),
        SELECTABLE_FOCUS_CLASSES,
        className,
      )}
    >
      {children}
    </button>
  );
}
