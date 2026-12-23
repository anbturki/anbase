"use client";

import { useMobile } from "@anbase/hooks";
import { useCallback, useMemo, useState } from "react";
import {
  SIDEBAR_COLLAPSIBLE,
  SIDEBAR_STATE,
  type SidebarCollapsible,
  type SidebarRailLabel,
  type SidebarState,
  type SidebarVariant,
} from "./sidebar-constants";
import type { SidebarContextValue } from "./sidebar-context";
import { useSidebarOpenState } from "./use-sidebar-open-state";

export interface SidebarConfig {
  defaultOpen: boolean;
  open: boolean | undefined;
  onOpenChange: ((open: boolean) => void) | undefined;
  defaultIsMobile: boolean | undefined;
  collapsible: SidebarCollapsible;
  variant: SidebarVariant;
  railLabel: SidebarRailLabel;
}

function resolveState(
  open: boolean,
  collapsible: SidebarCollapsible,
): SidebarState {
  const neverCollapses = collapsible === SIDEBAR_COLLAPSIBLE.none;
  return open || neverCollapses
    ? SIDEBAR_STATE.expanded
    : SIDEBAR_STATE.collapsed;
}

export function useSidebarContextValue(
  config: SidebarConfig,
): SidebarContextValue {
  const { collapsible, variant, railLabel } = config;
  const { open, setOpen, toggleOpen } = useSidebarOpenState(config);
  const [openMobile, setOpenMobile] = useState(false);
  const isMobile = useMobile(undefined, {
    defaultMatches: config.defaultIsMobile,
  });

  const toggle = useCallback(() => {
    if (isMobile) {
      setOpenMobile((previous) => !previous);
      return;
    }
    toggleOpen();
  }, [isMobile, toggleOpen]);

  const state = resolveState(open, collapsible);
  const isIconRail =
    state === SIDEBAR_STATE.collapsed &&
    collapsible === SIDEBAR_COLLAPSIBLE.icon &&
    !isMobile;

  return useMemo(
    () => ({
      open,
      setOpen,
      openMobile,
      setOpenMobile,
      toggle,
      isMobile,
      state,
      collapsible,
      variant,
      isIconRail,
      railLabel,
    }),
    [
      open,
      setOpen,
      openMobile,
      toggle,
      isMobile,
      state,
      collapsible,
      variant,
      isIconRail,
      railLabel,
    ],
  );
}
