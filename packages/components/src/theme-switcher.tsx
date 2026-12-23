"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import type { ComponentSize } from "./lib/variants";
import { THEME_MODES, type ThemeMode, useThemePort } from "./theme";
import type { ToggleVariant } from "./toggle";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";

const THEME_MODE_ICONS: Record<ThemeMode, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

function isThemeMode(value: string): value is ThemeMode {
  return (THEME_MODES as readonly string[]).includes(value);
}

export interface ThemeSwitcherProps {
  variant?: ToggleVariant;
  size?: ComponentSize;
  className?: string;
}

/**
 * `theme` is `undefined` until mounted (next-themes cannot know the saved
 * preference during SSR) - render nothing selected until then, rather than
 * guessing, to avoid a hydration mismatch.
 */
export function ThemeSwitcher({
  variant = "outline",
  size = "sm",
  ...props
}: ThemeSwitcherProps) {
  const { theme, setTheme } = useThemePort();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <ToggleGroup
      type="single"
      variant={variant}
      size={size}
      value={mounted ? theme : undefined}
      onValueChange={(next) => {
        if (isThemeMode(next)) {
          setTheme(next);
        }
      }}
      {...props}
    >
      {THEME_MODES.map((mode) => {
        const Icon = THEME_MODE_ICONS[mode];
        return (
          <ToggleGroupItem
            key={mode}
            value={mode}
            aria-label={THEME_MODE_LABELS[mode]}
            title={THEME_MODE_LABELS[mode]}
          >
            <Icon />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
