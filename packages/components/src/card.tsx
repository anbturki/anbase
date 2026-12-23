"use client";

import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { createContext, forwardRef, useContext } from "react";
import { roundedVariantMap } from "./lib/variants";

export const CARD_SIZES = ["default", "sm"] as const;
export type CardSize = (typeof CARD_SIZES)[number];

export const CARD_VARIANTS = ["default", "muted"] as const;
export type CardVariant = (typeof CARD_VARIANTS)[number];

export const CARD_TITLE_SIZES = ["default", "sm"] as const;
export type CardTitleSize = (typeof CARD_TITLE_SIZES)[number];

const CardSizeContext = createContext<CardSize>("default");

const cardVariants = cva(
  `${BORDER_WIDTH_CLASSES.all} border-border text-card-foreground`,
  {
    variants: {
      variant: {
        default: "bg-card shadow-sm",
        muted: "bg-muted/30 shadow-none",
      } satisfies Record<CardVariant, string>,
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      variant: "default",
      rounded: "lg",
    },
  },
);

export type CardProps = HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof cardVariants> & {
    size?: CardSize;
  };

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, rounded, variant, size = "default", ...props }, ref) => (
    <CardSizeContext.Provider value={size}>
      <div
        ref={ref}
        className={cn(cardVariants({ variant, rounded, className }))}
        {...props}
      />
    </CardSizeContext.Provider>
  ),
);
Card.displayName = "Card";

// sm is 2/3 of the density token so it still tracks the compact/comfortable density modes.
const CARD_PADDING_CLASSES: Record<CardSize, string> = {
  default: "p-(--card-padding)",
  sm: "p-[calc(var(--card-padding)*2/3)]",
};

const CARD_HEADER_GAP_CLASSES: Record<CardSize, string> = {
  default: "gap-(--card-header-gap)",
  sm: "gap-[calc(var(--card-header-gap)*2/3)]",
};

export type CardHeaderProps = HTMLAttributes<HTMLDivElement>;

export const CardHeader = forwardRef<HTMLDivElement, CardHeaderProps>(
  ({ className, ...props }, ref) => {
    const size = useContext(CardSizeContext);
    return (
      <div
        ref={ref}
        className={cn(
          "flex flex-col has-data-[slot=card-action]:grid has-data-[slot=card-action]:auto-rows-min has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-action]:items-start",
          CARD_HEADER_GAP_CLASSES[size],
          CARD_PADDING_CLASSES[size],
          className,
        )}
        {...props}
      />
    );
  },
);
CardHeader.displayName = "CardHeader";

const cardTitleVariants = cva("leading-none tracking-tight", {
  variants: {
    size: {
      default: "text-lg font-semibold",
      sm: "text-sm font-semibold",
    } satisfies Record<CardTitleSize, string>,
  },
  defaultVariants: {
    size: "default",
  },
});

export type CardTitleProps = HTMLAttributes<HTMLHeadingElement> &
  VariantProps<typeof cardTitleVariants>;

export const CardTitle = forwardRef<HTMLHeadingElement, CardTitleProps>(
  ({ className, size, ...props }, ref) => (
    <h3
      ref={ref}
      className={cn(cardTitleVariants({ size, className }))}
      {...props}
    />
  ),
);
CardTitle.displayName = "CardTitle";

export type CardActionProps = HTMLAttributes<HTMLDivElement>;

export const CardAction = forwardRef<HTMLDivElement, CardActionProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      {...props}
    />
  ),
);
CardAction.displayName = "CardAction";

export type CardDescriptionProps = HTMLAttributes<HTMLParagraphElement>;

export const CardDescription = forwardRef<
  HTMLParagraphElement,
  CardDescriptionProps
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

export type CardContentProps = HTMLAttributes<HTMLDivElement>;

export const CardContent = forwardRef<HTMLDivElement, CardContentProps>(
  ({ className, ...props }, ref) => {
    const size = useContext(CardSizeContext);
    return (
      <div
        ref={ref}
        className={cn(CARD_PADDING_CLASSES[size], "pt-0", className)}
        {...props}
      />
    );
  },
);
CardContent.displayName = "CardContent";

export type CardFooterProps = HTMLAttributes<HTMLDivElement>;

export const CardFooter = forwardRef<HTMLDivElement, CardFooterProps>(
  ({ className, ...props }, ref) => {
    const size = useContext(CardSizeContext);
    return (
      <div
        ref={ref}
        className={cn(
          "flex items-center",
          CARD_PADDING_CLASSES[size],
          "pt-0",
          className,
        )}
        {...props}
      />
    );
  },
);
CardFooter.displayName = "CardFooter";
