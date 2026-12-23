/**
 * A full semver 2.0.0 version (semver.org, "Backus-Naur Form Grammar"):
 * MAJOR.MINOR.PATCH, no leading zeros, optional pre-release and build.
 * Bun.semver cannot check this on its own: in Bun 1.4.2 `satisfies(v, "=" + v)`
 * is true for "", "1.2.3.4" and "v1.2.3", and `order` returns for "x".
 */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isSemverVersion(value: string): boolean {
  return SEMVER.test(value);
}

/** Whether `version` is newer than `than`; an invalid `than` counts as older, an invalid `version` never as newer. */
export function isNewerVersion(version: string, than: string): boolean {
  if (!isSemverVersion(version)) return false;
  if (!isSemverVersion(than)) return true;
  return Bun.semver.order(version, than) > 0;
}
