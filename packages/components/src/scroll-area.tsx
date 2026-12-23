"use client";

import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  type ScrollAreaRootProps,
  ScrollAreaScrollbar,
  type ScrollAreaScrollbarProps,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@anbase/primitives";
import { cn } from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export const ScrollArea: ForwardRefExoticComponent<
  ScrollAreaRootProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ScrollAreaRootProps>(
  ({ className, children, ...props }, ref) => (
    <ScrollAreaRoot
      ref={ref}
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaViewport className="h-full w-full rounded-[inherit]">
        {children}
      </ScrollAreaViewport>
      <ScrollBar />
      <ScrollAreaCorner />
    </ScrollAreaRoot>
  ),
);
ScrollArea.displayName = "ScrollArea";

export const ScrollBar: ForwardRefExoticComponent<
  ScrollAreaScrollbarProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ScrollAreaScrollbarProps>(
  ({ className, orientation = "vertical", ...props }, ref) => (
    <ScrollAreaScrollbar
      ref={ref}
      orientation={orientation}
      className={cn(
        "flex touch-none select-none transition-colors",
        orientation === "vertical" &&
          "h-full w-2.5 border-l border-l-transparent p-px",
        orientation === "horizontal" &&
          "h-2.5 flex-col border-t border-t-transparent p-px",
        className,
      )}
      {...props}
    >
      <ScrollAreaThumb className="relative flex-1 rounded-full bg-border" />
    </ScrollAreaScrollbar>
  ),
);
ScrollBar.displayName = "ScrollBar";
