"use client";

import {
  BORDER_WIDTH_CLASSES,
  cn,
  DENSITY_ATTRIBUTE,
  DENSITY_LEVELS,
} from "@anbase/ui";
import type {
  ComponentProps,
  ComponentType,
  MouseEventHandler,
  ReactNode,
} from "react";
import {
  TAB_ICON_CLASSES,
  TAB_LOOKS,
  TABS_PILL_ACTIVE_CLASSES,
  TABS_PILL_ITEM_CLASSES,
  TABS_PILL_TRACK_CLASSES,
  type TabLook,
} from "./lib/tabs-classes";
import { type Rounded, roundedVariantMap } from "./lib/variants";
import type { NavItem, SectionNav } from "./nav-model";
import { isActiveHref, resolveActiveHref } from "./resolve-active-href";

/**
 * The seam for a framework's client-side link (`next/link`, react-router's
 * `Link`), so this package never imports one. Must render an anchor and pass
 * every prop through to it.
 */
export type LinkComponent = ComponentType<{
  href: string;
  className?: string;
  "aria-current"?: "page";
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children: ReactNode;
}>;

export const SECTION_TABS_VARIANTS = TAB_LOOKS;
export type SectionTabsVariant = TabLook;

const [LINE_VARIANT, PILL_VARIANT] = SECTION_TABS_VARIANTS;

export interface SectionTabsProps
  extends Omit<ComponentProps<"nav">, "children"> {
  nav: SectionNav;
  activeHref?: string;
  linkComponent?: LinkComponent;
  variant?: SectionTabsVariant;
  rounded?: Rounded;
}

const ROUNDED_CLASSES = roundedVariantMap();

const NAV_VARIANT_CLASSES: Record<SectionTabsVariant, string> = {
  line: `flex h-(--section-tabs-line-height) shrink-0 items-center gap-1 overflow-x-auto bg-(--section-tabs-line-bg) px-(--section-tabs-line-padding-x) md:px-(--section-tabs-line-padding-x-md) ${BORDER_WIDTH_CLASSES.bottom} border-border`,
  pill: `flex w-fit max-w-full shrink-0 items-center overflow-x-auto ${TABS_PILL_TRACK_CLASSES}`,
};

const TAB_VARIANT_CLASSES: Record<SectionTabsVariant, string> = {
  line: "relative h-full px-(--section-tabs-item-padding-x)",
  pill: `font-medium ${TABS_PILL_ITEM_CLASSES}`,
};

const TAB_STATE_CLASSES: Record<
  SectionTabsVariant,
  { active: string; inactive: string }
> = {
  line: {
    active: "font-medium text-foreground",
    inactive: "text-muted-foreground hover:text-foreground",
  },
  pill: {
    active: TABS_PILL_ACTIVE_CLASSES.current,
    inactive: "hover:text-foreground",
  },
};

const TAB_CONTENT_CLASSES = `flex shrink-0 items-center whitespace-nowrap text-sm ${TAB_ICON_CLASSES}`;

const LINE_INDICATOR_CLASSES =
  "absolute inset-x-(--section-tabs-indicator-inset) bottom-0 h-(--section-tabs-indicator-height) rounded-(--section-tabs-indicator-radius) bg-(--section-tabs-indicator-color)";

export function SectionTabs({
  nav,
  activeHref,
  linkComponent,
  variant = LINE_VARIANT,
  rounded,
  className,
  ...props
}: SectionTabsProps) {
  const items = nav.groups.flatMap((group) => group.items);
  const resolved = resolveActiveHref(nav.groups, activeHref);
  const trackRounded =
    variant === PILL_VARIANT && rounded && ROUNDED_CLASSES[rounded];

  return (
    <nav
      aria-label={nav.title}
      {...{ [DENSITY_ATTRIBUTE]: DENSITY_LEVELS[0] }}
      {...props}
      className={cn(NAV_VARIANT_CLASSES[variant], trackRounded, className)}
    >
      {items.map((item) => (
        <SectionTab
          active={isActiveHref(item.href, resolved)}
          item={item}
          key={item.href}
          linkComponent={linkComponent}
          rounded={rounded}
          variant={variant}
        />
      ))}
    </nav>
  );
}

interface SectionTabProps {
  item: NavItem;
  active: boolean;
  linkComponent?: LinkComponent;
  variant: SectionTabsVariant;
  rounded?: Rounded;
}

function SectionTab({
  item,
  active,
  linkComponent,
  variant,
  rounded,
}: SectionTabProps) {
  const shape = cn(
    TAB_CONTENT_CLASSES,
    TAB_VARIANT_CLASSES[variant],
    rounded && ROUNDED_CLASSES[rounded],
  );

  if (item.disabled) {
    return (
      <span
        aria-disabled="true"
        className={cn(shape, "cursor-not-allowed text-muted-foreground/60")}
      >
        {item.icon}
        {item.label}
        {item.badge}
      </span>
    );
  }

  const Link = linkComponent ?? "a";
  const state = TAB_STATE_CLASSES[variant];

  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={cn(shape, active ? state.active : state.inactive)}
      href={item.href}
    >
      {item.icon}
      {item.label}
      {item.badge}
      {active && variant === LINE_VARIANT && (
        <span className={LINE_INDICATOR_CLASSES} />
      )}
    </Link>
  );
}
