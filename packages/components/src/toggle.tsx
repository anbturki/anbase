"use client";

import { ToggleRoot, type ToggleRootProps } from "@anbase/primitives";
import {
  CONTROL_GAP_CLASS,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_OUTLINE_CLASS,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";
import { controlSizeVariantMap } from "./lib/variants";

export const TOGGLE_VARIANTS = ["default", "outline"] as const;
export type ToggleVariant = (typeof TOGGLE_VARIANTS)[number];

export const toggleVariants = cva(
  `inline-flex items-center justify-center ${CONTROL_GAP_CLASS} rounded-md text-sm font-medium transition-colors ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_OUTLINE_CLASS} disabled:pointer-events-none ${DISABLED_OPACITY_CLASSES.disabled} hover:bg-muted hover:text-muted-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground`,
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-transparent hover:bg-accent hover:text-accent-foreground",
      },
      size: controlSizeVariantMap("button"),
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

export type ToggleProps = ToggleRootProps & VariantProps<typeof toggleVariants>;

export const Toggle: ForwardRefExoticComponent<
  ToggleProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, ToggleProps>(
  ({ className, variant, size, ...props }, ref) => (
    <ToggleRoot
      ref={ref}
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
Toggle.displayName = "Toggle";
