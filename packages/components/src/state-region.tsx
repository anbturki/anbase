import { cn, layout } from "@anbase/ui";
import type { ReactNode } from "react";

export const STATE_REGION_MAX_WIDTHS = ["sm", "md", "lg", "none"] as const;
export type StateRegionMaxWidth = (typeof STATE_REGION_MAX_WIDTHS)[number];

const MAX_WIDTH_CLASSES: Record<StateRegionMaxWidth, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  none: "",
};

export const STATE_REGION_PADDINGS = ["none", "sm", "md"] as const;
export type StateRegionPadding = (typeof STATE_REGION_PADDINGS)[number];

const PADDING_CLASSES: Record<StateRegionPadding, string> = {
  none: "",
  sm: "px-4",
  md: "px-6",
};

export const STATE_REGION_ALIGNMENTS = ["center", "start"] as const;
export type StateRegionAlign = (typeof STATE_REGION_ALIGNMENTS)[number];

const ALIGN_CLASSES: Record<StateRegionAlign, string> = {
  center: "items-center text-center",
  start: "items-start text-left",
};

export interface StateRegionProps {
  children: ReactNode;
  maxWidth?: StateRegionMaxWidth;
  padding?: StateRegionPadding;
  align?: StateRegionAlign;
  className?: string;
}

/**
 * Claims the leftover space in a flex column parent and centres whatever is
 * dropped into it - an EmptyState, an ErrorState, a spinner, an onboarding
 * card. Knows nothing about its children; only positions them. Relies on the
 * parent already being a flex column with `min-h-0` in its chain, per this
 * repo's dynamic-layout rule - it does not assert a height itself.
 */
export function StateRegion({
  children,
  maxWidth = "md",
  padding = "sm",
  align = "center",
  className,
}: StateRegionProps) {
  return (
    <div className={cn(layout("centered"), className)}>
      <div
        className={cn(
          "flex flex-col gap-3",
          ALIGN_CLASSES[align],
          MAX_WIDTH_CLASSES[maxWidth],
          PADDING_CLASSES[padding],
        )}
      >
        {children}
      </div>
    </div>
  );
}
