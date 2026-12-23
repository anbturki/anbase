import { type Ctx, wrapLayoutWithProvider } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR, CLIENT_LAYOUT } from "../paths";

const MODULE_VERSION = "0.1.0";

export const THEME_EXTERNAL_PACKAGES = modulePackages(["next-themes"]);

const PROVIDER_PATH = `${CLIENT_DIR}/src/providers/theme-provider.tsx`;

// `attribute="class"` is what @anbase/ui's tokens.css keys its .dark block
// on, and what the `@custom-variant dark` line the ui module writes matches.
const THEME_PROVIDER = `"use client";

import {
  ThemeProvider as NextThemesProvider,
  type ThemeProviderProps,
} from "next-themes";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
`;

const HTML_OPEN_TAG = /<html\b[^>]*>/;

/**
 * next-themes writes the theme class onto `<html>` after hydration, which
 * React reports as a mismatch unless that element opts out: "add
 * suppressHydrationWarning ... because next-themes updates that element"
 * (github.com/pacocoursey/next-themes).
 *
 * The already-applied check reads the `<html>` tag itself, never the whole
 * file: a layout carrying `suppressHydrationWarning` on `<body>` would
 * otherwise look done and be skipped, reintroducing the exact mismatch this
 * exists to prevent.
 */
export function suppressHtmlHydrationWarning(source: string): string {
  const tag = HTML_OPEN_TAG.exec(source)?.[0];
  if (tag === undefined) return source;
  if (tag.includes("suppressHydrationWarning")) return source;
  return source.replace(
    tag,
    tag.replace("<html", "<html suppressHydrationWarning"),
  );
}

const themeModule: BuiltInModule = {
  id: "theme",
  name: "Theme switching (next-themes)",
  description:
    "Adds next-themes to apps/client with a ThemeProvider on the class strategy - the one @anbase/ui's tokens.css switches on - defaulting to the system preference, wired into app/layout.tsx.",
  category: "theme",
  version: MODULE_VERSION,
  requires: ["base", "client"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    await ctx.bunAdd(
      CLIENT_DIR,
      await externalSpecs(ctx, CLIENT_DIR, THEME_EXTERNAL_PACKAGES),
    );

    if (!(await ctx.exists(PROVIDER_PATH))) {
      await ctx.write(PROVIDER_PATH, THEME_PROVIDER);
    }

    if (!(await ctx.exists(CLIENT_LAYOUT))) return;
    const source = await ctx.read(CLIENT_LAYOUT);
    const wrapped = wrapLayoutWithProvider(
      source,
      `import { ThemeProvider } from "@/providers/theme-provider";`,
      "ThemeProvider",
    );
    const next = suppressHtmlHydrationWarning(wrapped);
    if (next !== source) {
      await ctx.write(CLIENT_LAYOUT, next, { overwrite: true });
    }
  },

  async revert(ctx: Ctx) {
    // The layout wrap and the suppressHydrationWarning attribute stay, for the
    // same reason the query and i18n modules leave theirs: rewriting a file the
    // user edits by regex is riskier than the TS error the orphaned tag raises
    // once the provider file and the dependency are gone.
    await ctx.bunRemove(CLIENT_DIR, ["next-themes"]);
    await ctx.deleteFile(PROVIDER_PATH);
  },
};

export default themeModule;
