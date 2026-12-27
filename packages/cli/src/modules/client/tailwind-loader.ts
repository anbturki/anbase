import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR } from "../paths";

/** The Turbopack loader create-next-app sets Tailwind up with (nextjs.org/docs/app/getting-started/css#tailwind-css). */
export const TAILWIND_LOADER = "@tailwindcss/turbopack";

const LOADER_MANIFEST = `node_modules/${TAILWIND_LOADER}/package.json`;

/**
 * Whether the app compiles Tailwind through the Turbopack loader rather than
 * an older create-next-app's postcss.config.mjs. `anbase upgrade` renders
 * without create-next-app's package.json, so there the installed package tells.
 */
export async function usesTailwindLoader(ctx: Ctx): Promise<boolean> {
  const manifest = `${CLIENT_DIR}/package.json`;
  const declared =
    (await ctx.exists(manifest)) &&
    (await ctx.read(manifest)).includes(`"${TAILWIND_LOADER}"`);
  if (declared) return true;
  const own = await ctx.exists(`${CLIENT_DIR}/${LOADER_MANIFEST}`);
  return own || (await ctx.exists(LOADER_MANIFEST));
}
