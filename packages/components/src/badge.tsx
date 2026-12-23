"use client";

import {
  BORDER_WIDTH_CLASSES,
  CONTROL_FONT_CLASSES,
  cn,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { forwardRef } from "react";
import { roundedVariantMap } from "./lib/variants";

export const BADGE_VARIANTS = [
  "solid",
  "outline",
  "secondary",
  "destructive",
] as const;
export type BadgeVariant = (typeof BADGE_VARIANTS)[number];

export const BADGE_TONES = [
  "neutral",
  "info",
  "success",
  "warning",
  "destructive",
] as const;
export type BadgeTone = (typeof BADGE_TONES)[number];

export const BADGE_SIZES = ["default", "compact"] as const;
export type BadgeSize = (typeof BADGE_SIZES)[number];

const TONED_BADGE_VARIANTS = [
  "solid",
  "outline",
  "secondary",
] as const satisfies readonly BadgeVariant[];
type TonedBadgeVariant = (typeof TONED_BADGE_VARIANTS)[number];

const TONE_CLASSES: Record<TonedBadgeVariant, Record<BadgeTone, string>> = {
  solid: {
    neutral: "border-transparent bg-muted-foreground text-background",
    info: "border-transparent bg-info text-info-foreground",
    success: "border-transparent bg-success text-success-foreground",
    warning: "border-transparent bg-warning text-warning-foreground",
    destructive:
      "border-transparent bg-destructive text-destructive-foreground",
  },
  outline: {
    neutral: "border-border text-muted-foreground",
    info: "border-info/50 text-info",
    success: "border-success/50 text-success",
    warning: "border-warning/50 text-warning",
    destructive: "border-destructive/50 text-destructive",
  },
  secondary: {
    neutral: "border-transparent bg-muted text-muted-foreground",
    info: "border-transparent bg-info/10 text-info",
    success: "border-transparent bg-success/10 text-success",
    warning: "border-transparent bg-warning/10 text-warning",
    destructive: "border-transparent bg-destructive/10 text-destructive",
  },
};

const toneCompoundVariants = TONED_BADGE_VARIANTS.flatMap((variant) =>
  BADGE_TONES.map((tone) => ({
    variant,
    tone,
    class: TONE_CLASSES[variant][tone],
  })),
);

const badgeVariants = cva(
  `inline-flex items-center ${BORDER_WIDTH_CLASSES.all} font-medium transition-colors focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring`,
  {
    variants: {
      variant: {
        solid: "border-transparent bg-primary text-primary-foreground",
        outline: "border-border text-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
      },
      tone: {
        neutral: "",
        info: "",
        success: "",
        warning: "",
        destructive: "",
      } satisfies Record<BadgeTone, string>,
      size: {
        default: `px-(--badge-padding-x) py-(--badge-padding-y) ${CONTROL_FONT_CLASSES.sm}`,
        compact: "gap-1 px-1.5 py-0 text-xs",
      } satisfies Record<BadgeSize, string>,
      rounded: roundedVariantMap(),
    },
    compoundVariants: toneCompoundVariants,
    defaultVariants: {
      variant: "solid",
      size: "default",
      rounded: "full",
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants>;

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant, tone, size, rounded, ...props }, ref) => (
    <span
      ref={ref}
      className={cn(badgeVariants({ variant, tone, size, rounded, className }))}
      {...props}
    />
  ),
);
Badge.displayName = "Badge";
