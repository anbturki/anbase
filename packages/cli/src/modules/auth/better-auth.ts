/**
 * better-auth and its plugin packages release in lockstep: @better-auth/api-key
 * X peers on better-auth ^X (its package.json), so both install from one range.
 */
export const BETTER_AUTH_RANGE = "^1.7.7";

export const BETTER_AUTH_PACKAGE = "better-auth";
/**
 * better-auth's own CLI, run with bunx and never installed; released with
 * better-auth at the same version from 1.5 on. Below that the npm name is
 * another project's CLI, so it only runs inside BETTER_AUTH_RANGE.
 */
export const AUTH_CLI_PACKAGE = "auth";
export const API_KEY_PACKAGE = "@better-auth/api-key";

/** better-auth at the range AUTH_MODULE_EXTERNAL_PACKAGES records for it. */
export function betterAuthSpec(): string {
  return `${BETTER_AUTH_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`;
}

/**
 * The ranges the MCP OAuth and passkey plugins were trust-evaluated for:
 * @better-auth/mcp depends on @better-auth/oauth-provider, and each peers
 * exactly on better-call and @better-auth/utils (their package.json), so
 * they install at the better-auth version the workspace has
 * (better-auth-lockstep.ts), inside this range.
 */
export const MCP_OAUTH_VERSION = "1.7.7";
export const MCP_PACKAGE = "@better-auth/mcp";
export const OAUTH_PROVIDER_PACKAGE = "@better-auth/oauth-provider";
/** Client ID metadata documents; peers on @better-auth/oauth-provider at its own version. */
export const CIMD_PACKAGE = "@better-auth/cimd";

export const PASSKEY_VERSION = "1.7.7";
export const PASSKEY_PACKAGE = "@better-auth/passkey";

/** The better-auth packages the auth module installs with ctx.bunAdd, at the range it installs. */
export const AUTH_MODULE_EXTERNAL_PACKAGES = [
  { name: BETTER_AUTH_PACKAGE, range: BETTER_AUTH_RANGE },
  { name: API_KEY_PACKAGE, range: BETTER_AUTH_RANGE },
  { name: MCP_PACKAGE, range: MCP_OAUTH_VERSION },
  { name: OAUTH_PROVIDER_PACKAGE, range: MCP_OAUTH_VERSION },
  { name: CIMD_PACKAGE, range: MCP_OAUTH_VERSION },
  { name: PASSKEY_PACKAGE, range: PASSKEY_VERSION },
] as const;

export type AuthExternalPackage =
  (typeof AUTH_MODULE_EXTERNAL_PACKAGES)[number]["name"];

export function externalRange(name: AuthExternalPackage): string {
  const entry = AUTH_MODULE_EXTERNAL_PACKAGES.find(
    (external) => external.name === name,
  );
  if (entry === undefined) {
    throw new Error(`auth: ${name} is not in AUTH_MODULE_EXTERNAL_PACKAGES.`);
  }
  return entry.range;
}
