import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type { ReactNode } from "react";

export const SPLIT_LIST_WIDTHS = ["sm", "md", "lg"] as const;
export type SplitListWidth = (typeof SPLIT_LIST_WIDTHS)[number];
export const DEFAULT_SPLIT_LIST_WIDTH: SplitListWidth = "md";

const LIST_WIDTH_CLASSES: Record<SplitListWidth, string> = {
  sm: "w-1/4 xl:w-1/5",
  md: "w-1/3 xl:w-1/4",
  lg: "w-1/2 xl:w-1/3",
};

export const SPLIT_STACK_BREAKPOINTS = ["none", "sm", "md", "lg"] as const;
export type SplitStackBreakpoint = (typeof SPLIT_STACK_BREAKPOINTS)[number];

const ROOT_STACK_CLASSES: Record<SplitStackBreakpoint, string> = {
  none: "",
  sm: "max-sm:flex-col",
  md: "max-md:flex-col",
  lg: "max-lg:flex-col",
};

/**
 * Stacked, the list stops being a fixed-width column and shares the height
 * with the detail pane instead, so each keeps its own scroll.
 */
const LIST_STACK_CLASSES: Record<SplitStackBreakpoint, string> = {
  none: "",
  sm: "max-sm:w-full max-sm:flex-1 max-sm:border-r-0 max-sm:border-b-(length:--border-width)",
  md: "max-md:w-full max-md:flex-1 max-md:border-r-0 max-md:border-b-(length:--border-width)",
  lg: "max-lg:w-full max-lg:flex-1 max-lg:border-r-0 max-lg:border-b-(length:--border-width)",
};

export interface SplitLayoutProps {
  list: ReactNode;
  detail: ReactNode;
  listWidth?: SplitListWidth;
  stackBelow?: SplitStackBreakpoint;
  className?: string;
}

/**
 * Claims the leftover space in a flex column parent, like `StateRegion`: it
 * does not assert a height itself.
 */
export function SplitLayout({
  list,
  detail,
  listWidth = DEFAULT_SPLIT_LIST_WIDTH,
  stackBelow = "none",
  className,
}: SplitLayoutProps) {
  return (
    <div
      data-slot="split-layout"
      className={cn(
        "flex min-h-0 min-w-0 flex-1",
        ROOT_STACK_CLASSES[stackBelow],
        className,
      )}
    >
      <div
        data-slot="split-layout-list"
        className={cn(
          "flex min-h-0 min-w-0 shrink-0 flex-col overflow-auto bg-card",
          BORDER_WIDTH_CLASSES.right,
          LIST_WIDTH_CLASSES[listWidth],
          LIST_STACK_CLASSES[stackBelow],
        )}
      >
        {list}
      </div>
      <div
        data-slot="split-layout-detail"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto"
      >
        {detail}
      </div>
    </div>
  );
}
