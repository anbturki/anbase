import type { AuthPort } from "./auth-port";

export const AUTH_METHODS = [
  "password",
  "emailCode",
  "emailLink",
  "social",
  "passkey",
] as const;

export type AuthMethod = (typeof AUTH_METHODS)[number];

/**
 * The methods `port` supplies, in `allowed` order. An explicit `allowed` that
 * names a method the port lacks is a wiring mistake, so it throws rather than
 * silently rendering less than the config asked for.
 */
export function authMethods(
  port: AuthPort,
  allowed?: readonly AuthMethod[],
): readonly AuthMethod[] {
  if (!allowed) {
    return AUTH_METHODS.filter((method) => port[method] !== undefined);
  }
  const missing = allowed.filter((method) => port[method] === undefined);
  if (missing.length) {
    throw new Error(
      `AuthConfig.methods lists ${missing.join(", ")}, which the AuthPort does not implement.`,
    );
  }
  return allowed;
}
