// Only `[^~]?MAJOR[.MINOR[.PATCH]][-pre]` alternatives joined by `||` are
// read as ranges. Anything else (`>=`, hyphen ranges, `*`, tags, URLs) must
// equal the evaluated spec exactly, so an unfamiliar shape fails closed.
// Bun.semver.satisfies cannot decide this: it returns true for a range it
// cannot parse ("latest", "npm:x@1").
const ALTERNATIVE =
  /^([\^~])?(\d+)(?:\.(\d+)(?:\.(\d+)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)?)?$/;
const ALTERNATIVE_SEPARATOR = "||";
const CARET = "^";
const TILDE = "~";
const ZERO_MAJOR_PREFIX = "0.";
// The lowest pre-release of a version, so an exclusive upper bound also
// excludes that version's pre-releases, as npm ranges do.
const LOWEST_PRERELEASE = "-0";

interface Interval {
  readonly lower: string;
  /** The lower bound's release, set when the lower bound is a pre-release. */
  readonly prereleaseOf?: string;
  readonly upper: string;
  readonly upperInclusive: boolean;
}

/** The `||` alternatives of a range, trimmed. */
export function rangeAlternatives(spec: string): string[] {
  return spec
    .split(ALTERNATIVE_SEPARATOR)
    .map((alternative) => alternative.trim());
}

export function isSemverRange(spec: string): boolean {
  return parseRange(spec) !== undefined;
}

export function isExactVersion(spec: string): boolean {
  const interval = parseRange(spec);
  return interval?.length === 1 && interval[0]?.upperInclusive === true;
}

/**
 * Whether every version `spec` allows is inside `evaluated`: each of the
 * spec's intervals must sit inside one interval of the evaluated union.
 */
export function isCoveredBy(spec: string, evaluated: string): boolean {
  const specIntervals = parseRange(spec);
  const evaluatedIntervals = parseRange(evaluated);
  if (specIntervals === undefined || evaluatedIntervals === undefined) {
    return spec.trim() === evaluated.trim();
  }
  const merged = mergeIntervals(evaluatedIntervals);
  return specIntervals.every(
    (interval) =>
      isAllowedPrerelease(interval, evaluatedIntervals) &&
      merged.some((outer) => contains(outer, interval)),
  );
}

/** The widest range one evaluation of an exact `version` may cover. */
export function evaluationCeiling(version: string): string {
  const operator = version.startsWith(ZERO_MAJOR_PREFIX) ? TILDE : CARET;
  return `${operator}${version}`;
}

/**
 * The releases semver lets replace an exact `version` without a break: its
 * major (`^19`), or its minor on 0.x (`~0.4`).
 */
export function breakingLine(version: string): string {
  const [major = "0", minor = "0"] = version.split(".");
  if (major === "0") {
    return `${TILDE}0.${minor}`;
  }
  return `${CARET}${major}`;
}

/**
 * The alternatives of `range` that no evaluated version covers on its own
 * breaking line, or undefined when `range` is not a caret, tilde or exact
 * range. A range the consumer resolves (a peer, a provider constraint) may be
 * wider than one evaluation, but only along an evaluated version's line.
 */
export function alternativesOffEvaluatedLines(
  range: string,
  versions: readonly string[],
): string[] | undefined {
  if (!isSemverRange(range)) {
    return undefined;
  }
  return rangeAlternatives(range).filter(
    (alternative) =>
      !versions.some((version) => isOnLineOf(alternative, version)),
  );
}

function isOnLineOf(alternative: string, version: string): boolean {
  return (
    Bun.semver.satisfies(version, alternative) &&
    isCoveredBy(alternative, breakingLine(version))
  );
}

function parseRange(spec: string): Interval[] | undefined {
  const intervals: Interval[] = [];
  for (const alternative of spec.split(ALTERNATIVE_SEPARATOR)) {
    const interval = parseAlternative(alternative.trim());
    if (interval === undefined) {
      return undefined;
    }
    intervals.push(interval);
  }
  return intervals;
}

function parseAlternative(alternative: string): Interval | undefined {
  const match = ALTERNATIVE.exec(alternative);
  if (match === null) {
    return undefined;
  }
  const [, operator = "", majorText = "0", minorText, patchText, prerelease] =
    match;
  const major = Number(majorText);
  const minor = Number(minorText ?? 0);
  const patch = Number(patchText ?? 0);
  const release = `${major}.${minor}.${patch}`;
  const lower = `${release}${prerelease ?? ""}`;
  const prereleaseOf = prerelease === undefined ? undefined : release;

  if (operator === "" && patchText !== undefined) {
    return { lower, prereleaseOf, upper: lower, upperInclusive: true };
  }
  const next = nextExcluded(operator, [major, minor, patch], {
    hasMinor: minorText !== undefined,
    hasPatch: patchText !== undefined,
  });
  return {
    lower,
    prereleaseOf,
    upper: `${next}${LOWEST_PRERELEASE}`,
    upperInclusive: false,
  };
}

// node-semver's rules: ^1.2.3 <2.0.0, ^0.2.3 <0.3.0, ^0.0.3 <0.0.4,
// ^0 <1.0.0, ^0.0 <0.1.0; ~1.2.3 and 1.2 <1.3.0; ~1 and 1 <2.0.0.
function nextExcluded(
  operator: string,
  [major, minor, patch]: readonly [number, number, number],
  given: { readonly hasMinor: boolean; readonly hasPatch: boolean },
): string {
  const nextMajor = `${major + 1}.0.0`;
  const nextMinor = `${major}.${minor + 1}.0`;
  if (!given.hasMinor) {
    return nextMajor;
  }
  if (operator !== CARET) {
    return nextMinor;
  }
  if (major > 0) {
    return nextMajor;
  }
  if (minor > 0 || !given.hasPatch) {
    return nextMinor;
  }
  return `${major}.${minor}.${patch + 1}`;
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((left, right) =>
    Bun.semver.order(left.lower, right.lower),
  );
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && touches(last, interval)) {
      merged[merged.length - 1] = union(last, interval);
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

// `[1.0.0, 1.1.0-0)` and `[1.1.0, ...)` touch: the gap holds only 1.1.0's
// pre-releases, which isAllowedPrerelease already refuses.
function touches(left: Interval, right: Interval): boolean {
  if (Bun.semver.order(right.lower, left.upper) <= 0) {
    return true;
  }
  return left.upper === `${right.lower}${LOWEST_PRERELEASE}`;
}

function union(left: Interval, right: Interval): Interval {
  const order = Bun.semver.order(left.upper, right.upper);
  if (order > 0) {
    return left;
  }
  const upperInclusive =
    right.upperInclusive || (order === 0 && left.upperInclusive);
  return { lower: left.lower, upper: right.upper, upperInclusive };
}

function contains(outer: Interval, inner: Interval): boolean {
  if (Bun.semver.order(inner.lower, outer.lower) < 0) {
    return false;
  }
  const upperOrder = Bun.semver.order(inner.upper, outer.upper);
  const innerReachesExcludedBound =
    inner.upperInclusive && !outer.upperInclusive;
  return innerReachesExcludedBound ? upperOrder < 0 : upperOrder <= 0;
}

// npm lets a range match a pre-release only of the version its own bound
// names, so `0.2.0-rc.1` is not inside `^0.1.0` even though it sorts there.
function isAllowedPrerelease(
  interval: Interval,
  evaluated: readonly Interval[],
): boolean {
  if (interval.prereleaseOf === undefined) {
    return true;
  }
  return evaluated.some(
    (candidate) =>
      candidate.prereleaseOf === interval.prereleaseOf &&
      contains(candidate, interval),
  );
}
