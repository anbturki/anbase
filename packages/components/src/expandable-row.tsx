"use client";

import { cn } from "@anbase/ui";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible";
import { SELECTABLE_FOCUS_CLASSES } from "./lib/selectable";

export interface ExpandableRowProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  header: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}

export function ExpandableRow({
  open,
  onOpenChange,
  header,
  children,
  disabled = false,
  className,
}: ExpandableRowProps) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      disabled={disabled}
      className={cn("border-b last:border-b-0", className)}
    >
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors enabled:hover:bg-accent disabled:cursor-default",
          SELECTABLE_FOCUS_CLASSES,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3">{header}</span>
        {disabled ? (
          <span aria-hidden="true" className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t px-4 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
