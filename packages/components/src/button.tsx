"use client";

import { Slot } from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  CONTROL_GAP_CLASS,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_OUTLINE_CLASS,
  RING_OFFSET_CLASS,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { forwardRef } from "react";
import {
  COMPONENT_SIZES,
  controlSizeVariantMap,
  roundedVariantMap,
  squareControlClassName,
} from "./lib/variants";

export const BUTTON_VARIANTS = [
  "solid",
  "outline",
  "ghost",
  "secondary",
  "destructive",
  "link",
] as const;
export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

export const BUTTON_SIZES = [
  ...COMPONENT_SIZES,
  "icon",
  "icon-xs",
  "icon-sm",
  "icon-lg",
] as const;
export type ButtonSize = (typeof BUTTON_SIZES)[number];

const SURFACE_CLASSES = "bg-(image:--button-sheen) shadow-(--button-shadow)";

export const buttonVariants = cva(
  `inline-flex items-center justify-center ${CONTROL_GAP_CLASS} whitespace-nowrap font-medium transition-[color,background-color,border-color,outline-color,text-decoration-color,fill,stroke,box-shadow] disabled:pointer-events-none ${DISABLED_OPACITY_CLASSES.disabled} ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${RING_OFFSET_CLASS} ${FOCUS_OUTLINE_CLASS}`,
  {
    variants: {
      variant: {
        solid: `bg-primary text-primary-foreground hover:bg-primary/90 ${SURFACE_CLASSES}`,
        outline: `${BORDER_WIDTH_CLASSES.all} border-(--button-outline-border) bg-(--button-outline-bg) hover:bg-accent hover:text-accent-foreground ${SURFACE_CLASSES}`,
        ghost: "hover:bg-accent hover:text-accent-foreground",
        secondary: `bg-secondary text-secondary-foreground hover:bg-secondary/80 ${SURFACE_CLASSES}`,
        destructive: `bg-destructive text-destructive-foreground hover:bg-destructive/90 ${SURFACE_CLASSES}`,
        link: "text-primary-text underline-offset-4 hover:underline",
      },
      size: {
        ...controlSizeVariantMap("button"),
        icon: squareControlClassName("md"),
        "icon-xs": squareControlClassName("xs"),
        "icon-sm": squareControlClassName("sm"),
        "icon-lg": squareControlClassName("lg"),
      },
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      variant: "solid",
      size: "md",
      rounded: "lg",
    },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, rounded, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        data-slot="button"
        className={cn(buttonVariants({ variant, size, rounded, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
