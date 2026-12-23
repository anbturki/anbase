export const SIDEBAR_COLLAPSIBLE_MODES = ["offcanvas", "icon", "none"] as const;
export type SidebarCollapsible = (typeof SIDEBAR_COLLAPSIBLE_MODES)[number];
export const SIDEBAR_COLLAPSIBLE = {
  offcanvas: "offcanvas",
  icon: "icon",
  none: "none",
} as const satisfies { [K in SidebarCollapsible]: K };

export const SIDEBAR_VARIANTS = ["sidebar", "inset"] as const;
export type SidebarVariant = (typeof SIDEBAR_VARIANTS)[number];
export const SIDEBAR_VARIANT = {
  sidebar: "sidebar",
  inset: "inset",
} as const satisfies { [K in SidebarVariant]: K };

export const SIDEBAR_STATES = ["expanded", "collapsed"] as const;
export type SidebarState = (typeof SIDEBAR_STATES)[number];
export const SIDEBAR_STATE = {
  expanded: "expanded",
  collapsed: "collapsed",
} as const satisfies { [K in SidebarState]: K };

export const SIDEBAR_COOKIE_NAME = "anbase-sidebar-state";
export const SIDEBAR_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export const SIDEBAR_RAIL_LABELS = ["hidden", "below"] as const;
export type SidebarRailLabel = (typeof SIDEBAR_RAIL_LABELS)[number];
export const SIDEBAR_RAIL_LABEL = {
  hidden: "hidden",
  below: "below",
} as const satisfies { [K in SidebarRailLabel]: K };
