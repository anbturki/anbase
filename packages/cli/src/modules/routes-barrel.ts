import { posix } from "node:path";
import {
  type ChainEditResult,
  type ChainMount,
  type Ctx,
  mountInChain,
  unmountFromChain,
} from "@anbase/scaffold";
import { BACKEND_ROUTES_BARREL, BACKEND_ROUTES_DIR } from "./paths";
import { MODULE_WARNING_CODE, warn } from "./warnings";

/** A routes plugin a module mounts on the backend's routes barrel: `export const <exported>` in `<dir>/<file>.ts`. */
export interface RoutesFile {
  readonly file: string;
  readonly exported: string;
  /** The project-relative directory the file is in; the routes directory when left out. */
  readonly dir?: string;
}

function specifierFromBarrel(routes: RoutesFile): string {
  const dir = routes.dir ?? BACKEND_ROUTES_DIR;
  const path = posix.join(posix.relative(BACKEND_ROUTES_DIR, dir), routes.file);
  return path.startsWith("../") ? path : `./${path}`;
}

export function routesMount(routes: RoutesFile): ChainMount {
  return { identifier: routes.exported, from: specifierFromBarrel(routes) };
}

function sourceOrNull(result: ChainEditResult): string | null {
  return result.ok ? result.source : null;
}

/** The barrel with `.use(<exported>)` and its import; null when the barrel no longer has the generated chain. */
export function mountRoutes(source: string, routes: RoutesFile): string | null {
  return sourceOrNull(mountInChain(source, routesMount(routes)));
}

/** The barrel without the mount (and its import once unused); null when the barrel no longer has the generated chain. */
export function unmountRoutes(
  source: string,
  routes: RoutesFile,
): string | null {
  return sourceOrNull(unmountFromChain(source, routesMount(routes)));
}

/**
 * Applies `edit` to the routes barrel when the project has one; a barrel the
 * edit refuses is left as it is, with a warning naming the refusal and the
 * step to take by hand.
 */
async function editRoutesBarrel(
  ctx: Ctx,
  edit: (source: string) => ChainEditResult,
  manual: string,
): Promise<void> {
  if (!(await ctx.exists(BACKEND_ROUTES_BARREL))) return;
  const source = await ctx.read(BACKEND_ROUTES_BARREL);
  const result = edit(source);
  if (!result.ok) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${BACKEND_ROUTES_BARREL} no longer matches the generated shape (${result.reason}); ${manual} by hand.`,
    );
    return;
  }
  if (result.changed) {
    await ctx.write(BACKEND_ROUTES_BARREL, result.source, { overwrite: true });
  }
}

/** Mounts `routes` on the routes barrel, or warns to mount it by hand. */
export async function mountOnRoutesBarrel(
  ctx: Ctx,
  routes: RoutesFile,
): Promise<void> {
  await editRoutesBarrel(
    ctx,
    (source) => mountInChain(source, routesMount(routes)),
    `mount ${routes.exported}`,
  );
}

/** Takes `routes` off the routes barrel, or warns to remove it by hand. */
export async function unmountFromRoutesBarrel(
  ctx: Ctx,
  routes: RoutesFile,
): Promise<void> {
  await editRoutesBarrel(
    ctx,
    (source) => unmountFromChain(source, routesMount(routes)),
    `remove ${routes.exported}`,
  );
}
