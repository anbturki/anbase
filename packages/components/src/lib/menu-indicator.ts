"use client";

import { createContext, useContext } from "react";
import { CONTROL_ICON_CLASSES } from "./variants";

export const MENU_INDICATOR_SIDES = ["left", "right"] as const;
export type MenuIndicatorSide = (typeof MENU_INDICATOR_SIDES)[number];

/**
 * Set once on the menu content rather than per item. A menu whose rows put the
 * tick on different sides is worse than either consistent choice, and the
 * padding has to move with the indicator or the label runs under it - so the
 * two are decided together, in one place.
 */
export const MenuIndicatorSideContext =
  createContext<MenuIndicatorSide>("left");

export function useMenuIndicatorSide(): MenuIndicatorSide {
  return useContext(MenuIndicatorSideContext);
}

/**
 * An explicit `size-*` or `text-*` on an icon still wins over both, so the
 * indicator icons below are sized with `size-*` rather than `h-*`/`w-*`.
 */
export const MENU_ITEM_ICON_CLASSES = `gap-(--control-gap) [&_svg]:shrink-0 ${CONTROL_ICON_CLASSES.sm} [&_svg:not([class*='text-'])]:text-muted-foreground`;

/** Whole literals per side: Tailwind only generates what it finds verbatim. */
export const MENU_ITEM_INDICATOR_PADDING: Record<MenuIndicatorSide, string> = {
  left: "py-1.5 pl-8 pr-2",
  right: "py-1.5 pr-8 pl-2",
};

export const MENU_INDICATOR_POSITION: Record<MenuIndicatorSide, string> = {
  left: "absolute left-2 flex h-3.5 w-3.5 items-center justify-center",
  right: "absolute right-2 flex h-3.5 w-3.5 items-center justify-center",
};
