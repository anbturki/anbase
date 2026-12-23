"use client";

import { cn } from "@anbase/ui";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { forwardRef } from "react";
import { Button, type ButtonProps } from "./button";
import { StatusDot } from "./status-dot";

export interface FilterTriggerProps
  extends Omit<ButtonProps, "value" | "asChild" | "children"> {
  open: boolean;
  value: ReactNode;
  keyLabel?: string;
  dot?: string;
  icon?: ReactNode;
  meta?: string;
  chevron?: boolean;
}

export const FilterTrigger = forwardRef<HTMLButtonElement, FilterTriggerProps>(
  (
    {
      open,
      value,
      keyLabel,
      dot,
      icon,
      meta,
      chevron = true,
      variant = "outline",
      size = "sm",
      type = "button",
      className,
      ...props
    },
    ref,
  ) => {
    const state = open ? "open" : "closed";

    // Radix triggers inject their own data-state/aria-expanded through
    // asChild; spreading props last lets those win over the `open` fallback.
    return (
      <Button
        ref={ref}
        type={type}
        variant={variant}
        size={size}
        data-state={state}
        aria-expanded={open}
        className={cn("group/filter-trigger", className)}
        {...props}
      >
        {icon}
        {keyLabel ? (
          <span className="text-muted-foreground">{keyLabel}</span>
        ) : null}
        {dot ? <StatusDot tone={dot} /> : null}
        <span className="min-w-0 truncate">{value}</span>
        {meta ? (
          <span className="text-muted-foreground text-xs tabular-nums">
            {meta}
          </span>
        ) : null}
        {chevron ? (
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-data-[state=open]/filter-trigger:rotate-180"
          />
        ) : null}
      </Button>
    );
  },
);
FilterTrigger.displayName = "FilterTrigger";
