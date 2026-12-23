"use client";

import { cn } from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { forwardRef } from "react";
import { roundedVariantMap } from "./lib/variants";

const skeletonVariants = cva("animate-pulse bg-muted", {
  variants: {
    rounded: roundedVariantMap(),
  },
  defaultVariants: {
    rounded: "lg",
  },
});

export type SkeletonProps = HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof skeletonVariants>;

export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, rounded, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(skeletonVariants({ rounded, className }))}
      {...props}
    />
  ),
);
Skeleton.displayName = "Skeleton";
