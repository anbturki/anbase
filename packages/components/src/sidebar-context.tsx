"use client";

import { createContext, useContext } from "react";
import type {
  SidebarCollapsible,
  SidebarRailLabel,
  SidebarState,
  SidebarVariant,
} from "./sidebar-constants";

export type SidebarContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  /**
   * The mobile Sheet's own visibility, separate from `open` so a desktop
   * default of expanded never opens a drawer over the page on a phone. Always
   * starts closed and is never written to the cookie.
   */
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  toggle: () => void;
  isMobile: boolean;
  state: SidebarState;
  collapsible: SidebarCollapsible;
  variant: SidebarVariant;
  /**
   * True only when the sidebar is currently rendering as an icon rail. Derived
   * here so a descendant never has to recompute `!open && !isMobile && ...`,
   * which is the kind of expression that drifts between call sites.
   */
  isIconRail: boolean;
  railLabel: SidebarRailLabel;
};

export const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
}
