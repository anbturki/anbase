"use client";

import {
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { TextareaHTMLAttributes } from "react";
import { forwardRef } from "react";
import {
  FIELD_VARIANT_CLASSES,
  roundedVariantMap,
  textareaSizeVariantMap,
} from "./lib/variants";

const textareaVariants = cva(
  `flex w-full text-foreground transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled} focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible}`,
  {
    variants: {
      variant: FIELD_VARIANT_CLASSES,
      size: textareaSizeVariantMap(),
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      variant: "outline",
      size: "md",
      rounded: "lg",
    },
  },
);

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> &
  VariantProps<typeof textareaVariants>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, variant, size, rounded, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(textareaVariants({ variant, size, rounded, className }))}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";
