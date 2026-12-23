"use client";

import {
  BORDER_WIDTH_CLASSES,
  cn,
  DENSITY_ATTRIBUTE,
  DENSITY_LEVELS,
} from "@anbase/ui";
import type { ReactNode } from "react";
import type { NavGroup } from "./nav-model";
import { PrimaryNav } from "./primary-nav";
import type { LinkComponent } from "./section-tabs";
import {
  Sidebar,
  SidebarFooter,
  SidebarHeader,
  SidebarTrigger,
  useSidebar,
} from "./sidebar";

export interface ShellSidebarProps {
  brand: ReactNode;
  groups: NavGroup[];
  activeHref?: string;
  footer?: ReactNode;
  className?: string;
  linkComponent?: LinkComponent;
}

export function ShellSidebar({
  brand,
  groups,
  activeHref,
  footer,
  className,
  linkComponent,
}: ShellSidebarProps) {
  const { isIconRail } = useSidebar();

  return (
    <Sidebar
      className={className}
      {...{ [DENSITY_ATTRIBUTE]: DENSITY_LEVELS[0] }}
    >
      <SidebarHeader
        className={cn(
          "h-12 shrink-0 flex-row items-center gap-2 px-2 py-0",
          BORDER_WIDTH_CLASSES.bottom,
          "border-border",
        )}
      >
        <SidebarTrigger className="shrink-0" />
        {!isIconRail && brand}
      </SidebarHeader>
      <PrimaryNav
        activeHref={activeHref}
        groups={groups}
        linkComponent={linkComponent}
      />
      {footer !== undefined && (
        <SidebarFooter
          className={cn("p-1.5", BORDER_WIDTH_CLASSES.top, "border-border")}
        >
          {footer}
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
