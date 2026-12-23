"use client";

import { createContext, useContext } from "react";

export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const RESOLVED_THEMES = ["light", "dark"] as const;
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number];

export interface ThemePort {
  /** Persisted preference - may be "system". `undefined` until mounted on the client. */
  theme: ThemeMode | undefined;
  setTheme: (theme: ThemeMode) => void;
  /** `theme` with "system" resolved to the OS preference. `undefined` until mounted. */
  resolvedTheme: ResolvedTheme | undefined;
  /** The OS preference itself, regardless of the active `theme`. */
  systemTheme: ResolvedTheme | undefined;
}

export const ThemePortContext = createContext<ThemePort | null>(null);

/**
 * Always import this, never a theme library's own hook directly - that's
 * the seam that keeps swapping the underlying library a one-file change.
 */
export function useThemePort(): ThemePort {
  const context = useContext(ThemePortContext);
  if (!context) {
    throw new Error("useThemePort must be used within a ThemeProvider");
  }
  return context;
}
