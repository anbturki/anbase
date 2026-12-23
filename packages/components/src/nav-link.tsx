"use client";

import { CONTROL_HEIGHT_CLASSES, cn } from "@anbase/ui";
import type { NavItem } from "./nav-model";
import type { LinkComponent } from "./section-tabs";
import {
  SidebarMenuButton,
  type SidebarMenuButtonProps,
  useSidebar,
} from "./sidebar";
import { SIDEBAR_RAIL_LABEL } from "./sidebar-constants";
import {
  TooltipContent,
  TooltipPortal,
  TooltipRoot,
  TooltipTrigger,
} from "./tooltip";

export interface NavLinkProps
  extends Omit<
    SidebarMenuButtonProps,
    "asChild" | "children" | "disabled" | "icon" | "isActive"
  > {
  item: NavItem;
  active: boolean;
  onNavigate?: () => void;
  linkComponent?: LinkComponent;
}

const ROW_HEIGHT_CLASS = CONTROL_HEIGHT_CLASSES.sm;
const LABEL_ROW_CLASS = "flex items-center gap-(--control-gap)";

export function NavLink({
  item,
  active,
  onNavigate,
  linkComponent,
  className,
  ...props
}: NavLinkProps) {
  const { isIconRail, railLabel } = useSidebar();
  const Link = linkComponent ?? "a";
  // A labelled rail grows to fit icon and label, so the fixed row height is
  // left off there rather than overriding the button's own `h-auto`.
  const labelledRail = isIconRail && railLabel === SIDEBAR_RAIL_LABEL.below;
  const shared = {
    ...props,
    className: cn(!labelledRail && ROW_HEIGHT_CLASS, className),
    icon: item.icon,
    labelClassName: LABEL_ROW_CLASS,
  };
  const label = <span className="truncate">{item.label}</span>;

  // One tree in both states: SidebarMenuButton hides every non-icon child on
  // the rail itself, so the label must stay mounted for the expanded case.
  const button = item.disabled ? (
    <SidebarMenuButton {...shared} disabled>
      {label}
      {!isIconRail && item.badge}
    </SidebarMenuButton>
  ) : (
    <SidebarMenuButton {...shared} asChild isActive={active}>
      <Link href={item.href} onClick={onNavigate}>
        {label}
      </Link>
    </SidebarMenuButton>
  );

  if (!isIconRail || labelledRail) return button;

  return (
    <TooltipRoot>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipPortal>
        <TooltipContent side="right">{item.label}</TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  );
}
