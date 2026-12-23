"use client";

import {
  RadioGroupIndicator,
  RadioGroupItem as RadioGroupItemPrimitive,
  type RadioGroupItemProps,
  RadioGroupRoot,
  type RadioGroupRootProps,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { Circle } from "lucide-react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";
import { CHECKBOX_ICON_CLASSES, CHECKBOX_SIZE_CLASSES } from "./lib/variants";

export const RadioGroup: ForwardRefExoticComponent<
  RadioGroupRootProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, RadioGroupRootProps>(
  ({ className, ...props }, ref) => (
    <RadioGroupRoot
      ref={ref}
      className={cn("grid gap-2", className)}
      {...props}
    />
  ),
);
RadioGroup.displayName = "RadioGroup";

export const RadioGroupItem: ForwardRefExoticComponent<
  RadioGroupItemProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, RadioGroupItemProps>(
  ({ className, ...props }, ref) => (
    <RadioGroupItemPrimitive
      ref={ref}
      className={cn(
        `aspect-square ${CHECKBOX_SIZE_CLASSES.md} rounded-full ${BORDER_WIDTH_CLASSES.all} border-input text-primary-text outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible} data-[state=checked]:border-primary disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled}`,
        className,
      )}
      {...props}
    >
      <RadioGroupIndicator className="flex items-center justify-center">
        <Circle
          className={cn(CHECKBOX_ICON_CLASSES.md, "fill-current text-current")}
        />
      </RadioGroupIndicator>
    </RadioGroupItemPrimitive>
  ),
);
RadioGroupItem.displayName = "RadioGroupItem";
