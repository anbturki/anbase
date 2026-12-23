import {
  BORDER_WIDTH_CLASSES,
  cn,
  DENSITY_ATTRIBUTE,
  DENSITY_LEVELS,
} from "@anbase/ui";
import type { ReactNode } from "react";
import { SidebarTrigger } from "./sidebar";

export interface ShellHeaderProps {
  breadcrumb?: ReactNode;
  actions?: ReactNode;
}

/**
 * Fixed height on purpose: the row must not change size between routes, or
 * everything below it shifts when a section with different chrome loads.
 */
export function ShellHeader({ breadcrumb, actions }: ShellHeaderProps) {
  return (
    <header
      className={cn(
        "flex h-12 shrink-0 items-center gap-2 bg-sidebar px-3 md:px-4",
        BORDER_WIDTH_CLASSES.bottom,
        "border-border",
      )}
      {...{ [DENSITY_ATTRIBUTE]: DENSITY_LEVELS[0] }}
    >
      {/* The sidebar carries its own trigger, but on mobile it is a sheet and
          cannot be reopened from inside itself. */}
      <SidebarTrigger className="md:hidden" />
      <div className="flex min-w-0 flex-1 items-center gap-1">{breadcrumb}</div>
      <div className="flex shrink-0 items-center gap-1">{actions}</div>
    </header>
  );
}
