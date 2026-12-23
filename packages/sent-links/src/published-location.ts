// URL parsing collapses dot segments, so "/.//host" and "/./\host" arrive
// as a pathname starting "//": relayed as a relative Location, that is a
// protocol-relative redirect to another host.
const LEADING_SEPARATORS = /^[\\/]+/;
// Anything else is relative, "\/host" included, which parses to another host.
const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:/i;
const ROOT = "/";

export interface LocationContext {
  readonly apiOrigins: readonly string[];
  readonly webOrigin: string;
  /** What a relative `location` resolves against: the URL of the request the api answered. */
  readonly base: string;
  readonly publishedPath: (pathname: string) => string;
}

/** `location` resolved against `base`, or null when it is not a URL at all. */
export function parseLocation(location: string, base: string): URL | null {
  try {
    return new URL(location, base);
  } catch {
    return null;
  }
}

/**
 * Whether the forwarder moves `location` onto the web origin: any relative
 * one (a protocol-relative `//host/...` included), or one on the web origin
 * or an api origin.
 */
export function movesToWeb(
  location: string,
  target: URL,
  origins: readonly string[],
): boolean {
  if (!ABSOLUTE_URL.test(location)) return true;
  return origins.includes(target.origin);
}

/** The path a moved `target` lands on: never protocol-relative. */
export function landedPath(target: URL): string {
  return target.pathname.replace(LEADING_SEPARATORS, ROOT);
}

/**
 * `location` as an absolute URL on `webOrigin` when it is relative or on one
 * of `apiOrigins` (its path mapped by `publishedPath`); unchanged otherwise.
 */
export function moveLocation(
  location: string,
  { apiOrigins, webOrigin, base, publishedPath }: LocationContext,
): string {
  const web = new URL(webOrigin);
  const target = new URL(location, base);
  if (!movesToWeb(location, target, [web.origin, ...apiOrigins])) {
    return location;
  }
  const moved = new URL(web.origin);
  // Collapsed first, so "/.//api/..." maps like "/api/..." instead of
  // reaching the browser with its internal path.
  moved.pathname = publishedPath(landedPath(target));
  moved.search = target.search;
  moved.hash = target.hash;
  return moved.toString();
}
