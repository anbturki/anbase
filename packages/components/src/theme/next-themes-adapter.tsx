"use client";

import {
  ThemeProvider as NextThemesProvider,
  type ThemeProviderProps as NextThemesProviderProps,
  useTheme as useNextTheme,
} from "next-themes";
import type { ReactNode } from "react";
import {
  type ResolvedTheme,
  type ThemeMode,
  ThemePortContext,
} from "./theme-port";

export type ThemeProviderProps = NextThemesProviderProps;

function ThemePortBridge({ children }: { children: ReactNode }) {
  const { theme, setTheme, resolvedTheme, systemTheme } = useNextTheme();

  return (
    <ThemePortContext.Provider
      value={{
        theme: theme as ThemeMode | undefined,
        setTheme: setTheme as (mode: ThemeMode) => void,
        resolvedTheme: resolvedTheme as ResolvedTheme | undefined,
        systemTheme: systemTheme as ResolvedTheme | undefined,
      }}
    >
      {children}
    </ThemePortContext.Provider>
  );
}

/**
 * The sole current adapter for `ThemePort`, on `next-themes` - genuinely
 * framework-agnostic despite the name (no `next` peer dependency), so this
 * works unmodified outside Next.js too. No second adapter exists because
 * none is needed yet; the port is what makes a future swap a one-file change.
 */
export function ThemeProvider({
  attribute = "class",
  defaultTheme = "system",
  enableSystem = true,
  children,
  ...props
}: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute={attribute}
      defaultTheme={defaultTheme}
      enableSystem={enableSystem}
      {...props}
    >
      <ThemePortBridge>{children}</ThemePortBridge>
    </NextThemesProvider>
  );
}
