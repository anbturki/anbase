const PARAM_PREFIX = ":";
const SEPARATOR = "/";
// An encoded "/" or "\" in a :param would reach the internal router as
// another path segment once a server decodes it.
const ENCODED_SEPARATOR = /%(2f|5c)/i;

function isParam(segment: string): boolean {
  return segment.startsWith(PARAM_PREFIX);
}

function isParamValue(segment: string): boolean {
  return segment !== "" && !ENCODED_SEPARATOR.test(segment);
}

/** Whether some pathname could match both patterns. */
export function patternsOverlap(left: string, right: string): boolean {
  const leftSegments = left.split(SEPARATOR);
  const rightSegments = right.split(SEPARATOR);
  if (leftSegments.length !== rightSegments.length) return false;
  return leftSegments.every((segment, index) => {
    const other = rightSegments[index] ?? "";
    return segment === other || isParam(segment) || isParam(other);
  });
}

/** The `:param` segments of a path pattern, sorted. */
export function paramNames(pattern: string): string[] {
  return pattern.split(SEPARATOR).filter(isParam).sort();
}

/**
 * `pathname` matched against the `from` pattern and rewritten into `to`, each
 * `:param` carried across; null when it does not match.
 */
export function movePath(
  pathname: string,
  from: string,
  to: string,
): string | null {
  const patterns = from.split(SEPARATOR);
  const segments = pathname.split(SEPARATOR);
  if (segments.length !== patterns.length) return null;
  const params = new Map<string, string>();
  for (const [index, pattern] of patterns.entries()) {
    const segment = segments[index] ?? "";
    if (isParam(pattern)) {
      if (!isParamValue(segment)) return null;
      params.set(pattern, segment);
    } else if (pattern !== segment) {
      return null;
    }
  }
  return to
    .split(SEPARATOR)
    .map((pattern) => params.get(pattern) ?? pattern)
    .join(SEPARATOR);
}
