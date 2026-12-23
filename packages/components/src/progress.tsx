"use client";

import {
  ProgressIndicator,
  ProgressRoot,
  type ProgressRootProps,
} from "@anbase/primitives";
import { cn } from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export type ProgressProps = ProgressRootProps & { value?: number };

export const Progress: ForwardRefExoticComponent<
  ProgressProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value = 0, ...props }, ref) => (
    <ProgressRoot
      ref={ref}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-secondary",
        className,
      )}
      value={value}
      {...props}
    >
      <ProgressIndicator
        className="h-full w-full flex-1 bg-primary transition-transform"
        style={{ transform: `translateX(-${100 - value}%)` }}
      />
    </ProgressRoot>
  ),
);
Progress.displayName = "Progress";
