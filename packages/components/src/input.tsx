"use client";

import {
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { InputHTMLAttributes } from "react";
import { forwardRef } from "react";
import {
  controlSizeVariantMap,
  FIELD_VARIANT_CLASSES,
  roundedVariantMap,
} from "./lib/variants";

const inputVariants = cva(
  `flex w-full text-foreground transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled} focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible}`,
  {
    variants: {
      variant: FIELD_VARIANT_CLASSES,
      size: controlSizeVariantMap("field"),
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      variant: "outline",
      size: "md",
      rounded: "lg",
    },
  },
);

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> &
  VariantProps<typeof inputVariants>;

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant, size, rounded, type = "text", ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(inputVariants({ variant, size, rounded, className }))}
      {...props}
    />
  ),
);
Input.displayName = "Input";
