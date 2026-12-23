"use client";

import {
  PopoverAnchor,
  PopoverContent as PopoverContentPrimitive,
  type PopoverContentProps,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  SURFACE_ANIMATION_CLASSES,
} from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export { PopoverAnchor, PopoverRoot as Popover, PopoverTrigger };

export const POPOVER_SURFACE_CLASSES = `rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-4 text-popover-foreground shadow-md outline-hidden`;

export const PopoverContent: ForwardRefExoticComponent<
  PopoverContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, PopoverContentProps>(
  ({ className, align = "center", sideOffset = 4, ...props }, ref) => (
    <PopoverPortal>
      <PopoverContentPrimitive
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          `z-50 max-h-(--radix-popover-content-available-height) w-72 overflow-x-hidden overflow-y-auto ${POPOVER_SURFACE_CLASSES} origin-(--radix-popover-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
          className,
        )}
        {...props}
      />
    </PopoverPortal>
  ),
);
PopoverContent.displayName = "PopoverContent";
