import type { Ctx } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "../warnings";

/**
 * Writes only what is not already there. `apply` re-runs on a MODULE_VERSION
 * bump without `--force`, and these three files are exactly the ones a project
 * customises - auth providers, plugins, CORS - so an unconditional overwrite
 * silently discards that work.
 */
export async function writeUnlessCustomised(
  ctx: Ctx,
  path: string,
  contents: string,
): Promise<void> {
  if (!(await ctx.exists(path))) {
    await ctx.write(path, contents);
    return;
  }
  if ((await ctx.read(path)) === contents) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.EDIT_KEPT,
    `${path} has local changes; leaving it untouched.`,
  );
}
