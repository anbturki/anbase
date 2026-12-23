"use client";

import {
  HoverCardContent as HoverCardContentPrimitive,
  type HoverCardContentProps,
  HoverCardPortal,
  HoverCardRoot,
  HoverCardTrigger,
} from "@anbase/primitives";
import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export { HoverCardRoot as HoverCard, HoverCardTrigger };

export const HoverCardContent: ForwardRefExoticComponent<
  HoverCardContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, HoverCardContentProps>(
  ({ className, align = "center", sideOffset = 4, ...props }, ref) => (
    <HoverCardPortal>
      <HoverCardContentPrimitive
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          `z-50 w-64 rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-4 text-popover-foreground shadow-md outline-hidden`,
          className,
        )}
        {...props}
      />
    </HoverCardPortal>
  ),
);
HoverCardContent.displayName = "HoverCardContent";
