"use client";

import { cn, SEPARATOR_THICKNESS_CLASSES } from "@anbase/ui";
import type { HTMLAttributes } from "react";
import { forwardRef } from "react";

export const SEPARATOR_ORIENTATIONS = ["horizontal", "vertical"] as const;
export type SeparatorOrientation = (typeof SEPARATOR_ORIENTATIONS)[number];

export type SeparatorProps = HTMLAttributes<HTMLDivElement> & {
  orientation?: SeparatorOrientation;
};

export const Separator = forwardRef<HTMLDivElement, SeparatorProps>(
  ({ className, orientation = "horizontal", ...props }, ref) => (
    <div
      ref={ref}
      role="none"
      className={cn(
        "shrink-0 bg-border",
        orientation === "horizontal"
          ? `${SEPARATOR_THICKNESS_CLASSES.horizontal} w-full`
          : `h-full ${SEPARATOR_THICKNESS_CLASSES.vertical}`,
        className,
      )}
      {...props}
    />
  ),
);
Separator.displayName = "Separator";
