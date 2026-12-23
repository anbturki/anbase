import type { PackageFloor } from "@anbase/scaffold";
import { BETTER_AUTH_PACKAGE } from "./better-auth";
import { LOCKSTEP_PLUGINS } from "./better-auth-lockstep";

/**
 * The better-auth release that fixes GHSA-965c-763c-88jm (critical) and
 * GHSA-44jh-23m7-hpcf. Every plugin releases with better-auth at the same
 * version, so each is held to it too, keeping the family on one version.
 */
export const GHSA_965C_FIXED_IN = "1.7.7";

const GHSA_965C_REASON =
  "security: better-auth 1.7.7 stops OAuth state from signing in as another user through the magic link (GHSA-965c-763c-88jm, critical)";

/**
 * The lowest better-auth versions a project with the auth module may
 * declare. Append a floor for a new advisory; never lower one.
 */
export const AUTH_PACKAGE_FLOORS: readonly PackageFloor[] = [
  BETTER_AUTH_PACKAGE,
  ...LOCKSTEP_PLUGINS,
].map((name) => ({
  name,
  minimum: GHSA_965C_FIXED_IN,
  reason: GHSA_965C_REASON,
}));
