export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
}

const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * Deliberately narrow to `major.minor.patch` - full semver ranges and
 * pre-release/build metadata are out of scope, since every mobile app store
 * version this package has been checked against ships this exact shape.
 */
export function parseVersion(raw: string): ParsedVersion | null {
  const match = VERSION_PATTERN.exec(raw.trim());
  if (!match) return null;
  const [, major, minor, patch] = match;
  return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

/**
 * `null` means one side could not be parsed, not "equal" or "less than" - a
 * caller comparing a client-supplied version must be able to tell "the
 * strings aren't comparable" apart from a real ordering, since the two call
 * for opposite responses (pass through vs. block).
 */
export function compareVersions(a: string, b: string): number | null {
  const parsedA = parseVersion(a);
  const parsedB = parseVersion(b);
  if (!parsedA || !parsedB) return null;

  if (parsedA.major !== parsedB.major) return parsedA.major - parsedB.major;
  if (parsedA.minor !== parsedB.minor) return parsedA.minor - parsedB.minor;
  return parsedA.patch - parsedB.patch;
}
