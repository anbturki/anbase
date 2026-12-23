"use client";

import { cn } from "@anbase/ui";
import { NavGroupLabel } from "./nav-group-label";
import { NavLink } from "./nav-link";
import type { NavGroup } from "./nav-model";
import { isActiveHref, resolveActiveHref } from "./resolve-active-href";
import type { LinkComponent } from "./section-tabs";
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from "./sidebar";
import { TooltipProvider } from "./tooltip";

export interface PrimaryNavProps {
  groups: NavGroup[];
  activeHref?: string;
  linkComponent?: LinkComponent;
}

export function PrimaryNav({
  groups,
  activeHref,
  linkComponent,
}: PrimaryNavProps) {
  const resolved = resolveActiveHref(groups, activeHref);
  const { isMobile, isIconRail, setOpenMobile } = useSidebar();

  // Only the mobile sheet covers the content, so only it should close on a tap.
  function handleNavigate() {
    if (isMobile) setOpenMobile(false);
  }

  return (
    <TooltipProvider>
      <SidebarContent className="gap-0 p-2">
        {groups.map((group) => (
          <SidebarGroup
            className={cn("gap-0.5 py-2", isIconRail && "px-0")}
            key={group.id}
          >
            {group.label !== undefined && !isIconRail && (
              <NavGroupLabel label={group.label} />
            )}
            <SidebarMenu className="gap-0.5">
              {group.items.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <NavLink
                    active={isActiveHref(item.href, resolved)}
                    item={item}
                    linkComponent={linkComponent}
                    onNavigate={handleNavigate}
                  />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </TooltipProvider>
  );
}
