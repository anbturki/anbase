import type { Ctx } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  API_KEY_PACKAGE,
  BETTER_AUTH_PACKAGE,
  CIMD_PACKAGE,
  externalRange,
  MCP_PACKAGE,
  OAUTH_PROVIDER_PACKAGE,
  PASSKEY_PACKAGE,
} from "./better-auth";

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** better-auth plugins that peer on better-auth's own packages at their own version, so they install at better-auth's. */
export const LOCKSTEP_PLUGINS = [
  API_KEY_PACKAGE,
  MCP_PACKAGE,
  OAUTH_PROVIDER_PACKAGE,
  CIMD_PACKAGE,
  PASSKEY_PACKAGE,
] as const;
export type LockstepPlugin = (typeof LOCKSTEP_PLUGINS)[number];

function manifestPaths(workspace: string, name: string): string[] {
  const own = `node_modules/${name}/package.json`;
  return [`${workspace}/${own}`, own];
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function versionOf(text: string): string | null {
  const parsed = parsedJson(text);
  if (typeof parsed !== "object" || parsed === null) return null;
  const version: unknown = Reflect.get(parsed, "version");
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  return version;
}

/** The version of `name` the workspace resolves, or null when none is installed (a render, a test). */
export async function installedVersion(
  ctx: Ctx,
  workspace: string,
  name: string,
): Promise<string | null> {
  for (const path of manifestPaths(workspace, name)) {
    if (await ctx.exists(path)) return versionOf(await ctx.read(path));
  }
  return null;
}

/**
 * `plugin` at exactly the better-auth the workspace already has: `bun add` of
 * a range keeps a locked better-auth and takes the newest plugin, so a range
 * alone installs two versions. A better-auth outside the range the plugin
 * was trust-evaluated for installs that range instead, with a warning.
 */
export async function lockstepSpec(
  ctx: Ctx,
  workspace: string,
  plugin: LockstepPlugin,
): Promise<string> {
  const range = externalRange(plugin);
  const betterAuth = await installedVersion(
    ctx,
    workspace,
    BETTER_AUTH_PACKAGE,
  );
  if (betterAuth === null) return `${plugin}@${range}`;
  if (Bun.semver.satisfies(betterAuth, range)) return `${plugin}@${betterAuth}`;
  warn(
    ctx,
    MODULE_WARNING_CODE.AUTH_PLUGIN_OUT_OF_RANGE,
    `auth: ${workspace} has ${BETTER_AUTH_PACKAGE} ${betterAuth}, outside the range ${plugin} was evaluated for (${range}), so ${plugin}@${range} is installed instead of ${betterAuth}; move ${BETTER_AUTH_PACKAGE} into ${range} (bun add ${BETTER_AUTH_PACKAGE}@${range} in ${workspace}).`,
  );
  return `${plugin}@${range}`;
}

// What lockstepSpec would install: the plugin at better-auth's version while
// that is inside the plugin's evaluated range, else both moved into that range.
function alignedSpecs(betterAuth: string, plugin: LockstepPlugin): string {
  const range = externalRange(plugin);
  if (Bun.semver.satisfies(betterAuth, range)) return `${plugin}@${betterAuth}`;
  return `${BETTER_AUTH_PACKAGE}@${range} ${plugin}@${range}`;
}

/** The fixes for every lockstep plugin whose version differs from better-auth's in `workspace`. */
export async function lockstepMismatches(
  ctx: Ctx,
  workspace: string,
): Promise<string[]> {
  const betterAuth = await installedVersion(
    ctx,
    workspace,
    BETTER_AUTH_PACKAGE,
  );
  if (betterAuth === null) return [];
  const mismatches: string[] = [];
  for (const plugin of LOCKSTEP_PLUGINS) {
    const version = await installedVersion(ctx, workspace, plugin);
    if (version === null || version === betterAuth) continue;
    mismatches.push(
      `auth: ${workspace} has ${BETTER_AUTH_PACKAGE} ${betterAuth} and ${plugin} ${version}, which must be one version; run bun add ${alignedSpecs(betterAuth, plugin)} in ${workspace}.`,
    );
  }
  return mismatches;
}

/** Installs each plugin at better-auth's version in each workspace, then warns about any that still differ. */
export async function addLockstepPlugins(
  ctx: Ctx,
  installs: ReadonlyArray<{
    readonly workspace: string;
    readonly plugins: readonly LockstepPlugin[];
    /** Other specs added in the same bun add. */
    readonly with?: readonly string[];
  }>,
): Promise<void> {
  for (const { workspace, plugins, with: others = [] } of installs) {
    const specs: string[] = [];
    for (const plugin of plugins) {
      specs.push(await lockstepSpec(ctx, workspace, plugin));
    }
    await ctx.bunAdd(workspace, [...specs, ...others]);
    for (const mismatch of await lockstepMismatches(ctx, workspace)) {
      warn(ctx, MODULE_WARNING_CODE.AUTH_PLUGIN_VERSION_MISMATCH, mismatch);
    }
  }
}
