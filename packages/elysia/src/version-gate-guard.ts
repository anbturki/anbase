import { ForbiddenError } from "@anbase/errors";
import { checkVersion, type VersionRequirement } from "@anbase/version-gate";
import { Elysia } from "elysia";
import { seedOf } from "./seed";

export type VersionGateLookup = (
  platform: string,
) => VersionRequirement | undefined;

export type VersionGateOptions = {
  /** Default "x-client-platform" - never hardcoded to one product's naming. */
  platformHeader?: string;
  /** Default "x-client-version" - never hardcoded to one product's naming. */
  versionHeader?: string;
};

export const DEFAULT_PLATFORM_HEADER = "x-client-platform";
export const DEFAULT_VERSION_HEADER = "x-client-version";

/**
 * A macro, not a raw `beforeHandle` a caller wires by hand - the same
 * `{ versionGate: true }` per-route opt-in shape as this codebase's own
 * `auth: true` macro, so only the routes that need gating (typically
 * sign-in) carry the cost.
 *
 * Fails open, deliberately, in every case the package cannot resolve with
 * confidence: no platform/version header present, an unrecognized platform
 * key, or an unparseable version string all pass the request through
 * untouched - mirroring `rateLimitGuard`'s own treatment of an unattributable
 * subject. Only a version confirmed below `minimumVersion` blocks.
 */
export function versionGateGuard(
  lookup: VersionGateLookup,
  options: VersionGateOptions = {},
) {
  const platformHeader = options.platformHeader ?? DEFAULT_PLATFORM_HEADER;
  const versionHeader = options.versionHeader ?? DEFAULT_VERSION_HEADER;

  return new Elysia({
    name: "anbase-version-gate",
    seed: seedOf(lookup),
  }).macro({
    versionGate: (enabled: boolean) => ({
      beforeHandle({ request }: { request: Request }): void {
        if (!enabled) return;

        const platform = request.headers.get(platformHeader);
        const clientVersion = request.headers.get(versionHeader);
        if (!platform || !clientVersion) return;

        const requirement = lookup(platform);
        if (!requirement) return;

        const { belowMinimum } = checkVersion(clientVersion, requirement);
        if (!belowMinimum) return;

        throw new ForbiddenError(
          "This client version is no longer supported.",
          {
            reason: "upgrade_required",
            platform,
            clientVersion,
            minimumVersion: requirement.minimumVersion ?? null,
            ...requirement.meta,
          },
        );
      },
    }),
  });
}
