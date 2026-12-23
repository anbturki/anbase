import { posix } from "node:path";
import { CTX_TARGET, type Ctx } from "@anbase/scaffold";
import { CLIENT_DIR, CLIENT_GLOBALS_CSS } from "./paths";
import { MODULE_WARNING_CODE, warn } from "./warnings";

// Derived from CLIENT_DIR/CLIENT_GLOBALS_CSS rather than hand-counted, so
// neither can silently desync from the paths they describe - a moved
// CLIENT_DIR or a deeper CLIENT_GLOBALS_CSS updates these for free instead
// of pointing an @source at a directory that no longer exists, which
// Tailwind would treat as just another silent no-op.
const GLOBALS_CSS_DIR = posix.dirname(CLIENT_GLOBALS_CSS);
const APP_NODE_MODULES = `${posix.relative(GLOBALS_CSS_DIR, CLIENT_DIR)}/node_modules`;
const ROOT_NODE_MODULES = `${posix.relative(GLOBALS_CSS_DIR, ".")}/node_modules`;

/**
 * Tailwind v4 excludes node_modules from class scanning, so a dependency's
 * classes never reach the compiled CSS without an explicit `@source` - every
 * component then renders unstyled, with no error and no warning
 * (tailwindcss.com/docs/detecting-classes-in-source-files).
 *
 * Both candidate paths are emitted unconditionally rather than detecting the
 * layout once at apply time. Bun's `--linker` decides where a workspace
 * member's dependency lands: `isolated` (bun.com/docs/cli/install - the
 * default for a fresh workspace, which is exactly what `anbase init`
 * scaffolds) puts it under the app's own node_modules, `hoisted`
 * (npm/yarn-style) puts it at the workspace root instead - and a later
 * install (a different Docker stage, a CI runner, a linker override) can
 * use a different layout than the one active right now. A `@source` that
 * matches no files is already Tailwind's own no-op with no warning, which
 * is what makes a wrong single guess dangerous - so the unmatched line here
 * costs nothing and the matched one survives either layout.
 */
function sourceLines(pkg: string): readonly [string, string] {
  return [
    `@source "${APP_NODE_MODULES}/${pkg}/dist";`,
    `@source "${ROOT_NODE_MODULES}/${pkg}/dist";`,
  ];
}

export async function addTailwindSource(ctx: Ctx, pkg: string): Promise<void> {
  if (!(await ctx.exists(CLIENT_GLOBALS_CSS))) return;
  const css = await ctx.read(CLIENT_GLOBALS_CSS);
  if (css.includes(`/${pkg}/dist"`)) return;

  const [appLine, rootLine] = sourceLines(pkg);
  const lines = css.split("\n");
  const anchor = lastIndexMatching(lines, (l) => l.startsWith("@source "));
  const fallback = lastIndexMatching(lines, (l) => l.startsWith("@import "));
  const at = anchor >= 0 ? anchor : fallback;
  if (at < 0) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${CLIENT_GLOBALS_CSS} has no @import or @source line to anchor to; add \`${appLine}\` and \`${rootLine}\` by hand or ${pkg}'s components render unstyled.`,
    );
    return;
  }

  lines.splice(at + 1, 0, appLine, rootLine);
  await ctx.write(CLIENT_GLOBALS_CSS, lines.join("\n"), { overwrite: true });
  await warnIfSourceUnresolved(ctx, pkg);
}

/**
 * Neither @source line matching anything is exactly the silent failure mode
 * this function exists to catch - the CSS build still succeeds either way,
 * so this is the only place left to say something. Skipped in a render:
 * bunAdd never actually installs there, so the check would always fail.
 */
async function warnIfSourceUnresolved(ctx: Ctx, pkg: string): Promise<void> {
  if (ctx.target === CTX_TARGET.render) return;
  const appDist = `${CLIENT_DIR}/node_modules/${pkg}/dist`;
  const rootDist = `node_modules/${pkg}/dist`;
  if ((await ctx.exists(appDist)) || (await ctx.exists(rootDist))) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.TAILWIND_SOURCE_UNRESOLVED,
    `Neither ${appDist} nor ${rootDist} exists, so the @source lines just added for ${pkg} match no files - its Tailwind classes will not compile into ${CLIENT_GLOBALS_CSS}. Check that ${pkg} installed successfully.`,
  );
}

export async function removeTailwindSource(
  ctx: Ctx,
  pkg: string,
): Promise<void> {
  if (!(await ctx.exists(CLIENT_GLOBALS_CSS))) return;
  const css = await ctx.read(CLIENT_GLOBALS_CSS);
  if (!css.includes(`/${pkg}/dist"`)) return;

  const kept = css
    .split("\n")
    .filter((line) => !line.includes(`/${pkg}/dist"`));
  await ctx.write(CLIENT_GLOBALS_CSS, kept.join("\n"), { overwrite: true });
}

function lastIndexMatching(
  lines: readonly string[],
  predicate: (line: string) => boolean,
): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line !== undefined && predicate(line)) return i;
  }
  return -1;
}
