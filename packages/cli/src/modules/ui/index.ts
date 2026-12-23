import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR, CLIENT_GLOBALS_CSS } from "../paths";
import { addTailwindSource, removeTailwindSource } from "../tailwind-source";

const MODULE_VERSION = "0.1.1";

const COMPONENTS_PACKAGE = "@anbase/components";

export const UI_EXTERNAL_PACKAGES = modulePackages([
  "lucide-react",
  "radix-ui",
]);

// Replaces create-next-app's stylesheet, whose own `:root` background and
// foreground plus its prefers-color-scheme block are declared after the
// import and would win the cascade over tokens.css - the app would ignore
// both the token palette and the .dark class.
const GLOBALS_CSS = `@import "tailwindcss";
@import "@anbase/ui/tokens.css";

/* tokens.css switches on a .dark class; Tailwind's own dark: variant follows
   prefers-color-scheme until told otherwise. */
@custom-variant dark (&:where(.dark, .dark *));

@theme inline {
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
}

body {
  background: var(--background);
  color: var(--foreground);
  font-family: var(--font-sans), system-ui, sans-serif;
}
`;

const uiModule: BuiltInModule = {
  id: "ui",
  name: "Design system on @anbase/ui + @anbase/components",
  description:
    "Wires @anbase/ui's design tokens into apps/client's stylesheet and installs @anbase/components, the styled component kit built on them. No shadcn registry - @anbase/components is the kit.",
  category: "ui",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "client"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    // lucide-react and radix-ui are peers of @anbase/components and
    // @anbase/primitives: the app owns the single copy each renders against.
    const external = await externalSpecs(ctx, CLIENT_DIR, UI_EXTERNAL_PACKAGES);
    await ctx.bunAdd(CLIENT_DIR, [
      anbaseSpec("@anbase/ui"),
      anbaseSpec(COMPONENTS_PACKAGE),
      ...external,
    ]);

    const current = (await ctx.exists(CLIENT_GLOBALS_CSS))
      ? await ctx.read(CLIENT_GLOBALS_CSS)
      : "";
    if (!current.includes("@anbase/ui/tokens.css")) {
      await ctx.write(CLIENT_GLOBALS_CSS, GLOBALS_CSS, { overwrite: true });
    }

    await addTailwindSource(ctx, COMPONENTS_PACKAGE);
  },

  async revert(ctx: Ctx) {
    await ctx.bunRemove(CLIENT_DIR, [
      "@anbase/ui",
      COMPONENTS_PACKAGE,
      "lucide-react",
      "radix-ui",
    ]);
    await removeTailwindSource(ctx, COMPONENTS_PACKAGE);

    // Only the token import goes; the rest of the stylesheet (including
    // anything the user added to it) stays, so the app still builds.
    if (!(await ctx.exists(CLIENT_GLOBALS_CSS))) return;
    const css = await ctx.read(CLIENT_GLOBALS_CSS);
    const kept = css
      .split("\n")
      .filter((line) => !line.includes("@anbase/ui/tokens.css"));
    await ctx.write(CLIENT_GLOBALS_CSS, kept.join("\n"), { overwrite: true });
  },
};

export default uiModule;
