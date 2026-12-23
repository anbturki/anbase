import { compareVersions } from "./compare-versions";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface VersionRequirement {
  minimumVersion?: string;
  recommendedVersion?: string;
  /**
   * Deliberately opaque: an update link (an app store URL, a download page,
   * a deep-link target) is always product-specific, so this package carries
   * it through without an opinion on its shape.
   */
  meta?: Readonly<Record<string, JsonValue>>;
}

export interface VersionCheckResult {
  belowMinimum: boolean;
  belowRecommended: boolean;
}

function isBelow(clientVersion: string, threshold: string): boolean {
  const comparison = compareVersions(clientVersion, threshold);
  return comparison !== null && comparison < 0;
}

/**
 * An unparseable `clientVersion` reads as "not below" on both counts, never
 * as a thrown error - a malformed version header is exactly the kind of
 * input a gate must fail open on, not crash a request over.
 */
export function checkVersion(
  clientVersion: string,
  requirement: VersionRequirement,
): VersionCheckResult {
  return {
    belowMinimum:
      requirement.minimumVersion !== undefined &&
      isBelow(clientVersion, requirement.minimumVersion),
    belowRecommended:
      requirement.recommendedVersion !== undefined &&
      isBelow(clientVersion, requirement.recommendedVersion),
  };
}
