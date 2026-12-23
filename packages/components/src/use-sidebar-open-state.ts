"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SIDEBAR_COOKIE_MAX_AGE_SECONDS,
  SIDEBAR_COOKIE_NAME,
} from "./sidebar-constants";

function writeSidebarCookie(open: boolean): void {
  if (typeof document === "undefined") {
    return;
  }
  document.cookie = `${SIDEBAR_COOKIE_NAME}=${open}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE_SECONDS}`;
}

function isDevelopment(): boolean {
  return (
    typeof process !== "undefined" && process.env.NODE_ENV !== "production"
  );
}

function useControlModeSwitchWarning(isControlled: boolean): void {
  const wasControlled = useRef(isControlled);
  useEffect(() => {
    if (wasControlled.current !== isControlled && isDevelopment()) {
      console.warn(
        "SidebarProvider switched between controlled and uncontrolled `open`. Pick one for the provider's lifetime.",
      );
    }
    wasControlled.current = isControlled;
  }, [isControlled]);
}

export interface SidebarOpenStateOptions {
  open: boolean | undefined;
  defaultOpen: boolean;
  onOpenChange: ((open: boolean) => void) | undefined;
}

export interface SidebarOpenState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
}

/**
 * Radix `useControllableState` semantics: `onOpenChange` fires only on a real
 * change, and only the uncontrolled path writes the cookie.
 */
export function useSidebarOpenState({
  open: openProp,
  defaultOpen,
  onOpenChange,
}: SidebarOpenStateOptions): SidebarOpenState {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const open = openProp ?? uncontrolledOpen;
  // Read by setOpen so two calls in one event see each other, the way a
  // functional state update would.
  const latestOpen = useRef(open);
  latestOpen.current = open;
  useControlModeSwitchWarning(isControlled);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next === latestOpen.current) {
        return;
      }
      latestOpen.current = next;
      if (!isControlled) {
        setUncontrolledOpen(next);
        writeSidebarCookie(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const toggleOpen = useCallback(() => {
    setOpen(!latestOpen.current);
  }, [setOpen]);

  return { open, setOpen, toggleOpen };
}
