import { movePath } from "./path-pattern";
import type { SentLinkTable } from "./sent-link";

/**
 * What the forwarder does with a redirect the api answered to one of its own
 * internal paths the table does not publish: `keep` relays it onto the web
 * origin with that path (served by whatever the web app has there),
 * `unmatched` answers with `onUnmatched` instead, `refuse` with
 * `onRefusedRedirect` (a 502 by default).
 */
export const UNMAPPED_REDIRECT = {
  keep: "keep",
  unmatched: "unmatched",
  refuse: "refuse",
} as const;

export const UNMAPPED_REDIRECTS = [
  UNMAPPED_REDIRECT.keep,
  UNMAPPED_REDIRECT.unmatched,
  UNMAPPED_REDIRECT.refuse,
] as const;

export type UnmappedRedirect = (typeof UNMAPPED_REDIRECTS)[number];

export function isUnmappedRedirect(value: string): value is UnmappedRedirect {
  return UNMAPPED_REDIRECTS.some((mode) => mode === value);
}

/** Whether a pathname on the api origin belongs to the api, not to a page the web app serves. */
export type InternalPathMatcher = (pathname: string) => boolean;

const SEPARATOR = "/";
const PARAM_PREFIX = ":";

function internalPaths(table: SentLinkTable): string[] {
  return Object.values(table).flatMap((link) =>
    link.internal === null ? [] : [link.internal],
  );
}

function commonMount(paths: readonly string[]): string[] {
  const [first, ...rest] = paths.map((path) =>
    path.split(SEPARATOR).filter((segment) => segment !== ""),
  );
  if (first === undefined) return [];
  const mount: string[] = [];
  for (const [index, segment] of first.entries()) {
    const shared = rest.every((segments) => segments[index] === segment);
    if (!shared || segment.startsWith(PARAM_PREFIX)) break;
    mount.push(segment);
  }
  return mount;
}

/**
 * By default a path is the api's when it sits under the mount every internal
 * path in the table shares (`/api/auth` for better-auth's), so a redirect to
 * the app's own `/dashboard` is never counted. A table with no shared mount
 * classifies nothing.
 */
export function defaultInternalPathMatcher(
  table: SentLinkTable,
): InternalPathMatcher {
  const segments = commonMount(internalPaths(table));
  if (!segments.length) return () => false;
  const mount = `${SEPARATOR}${segments.join(SEPARATOR)}`;
  return (pathname) =>
    pathname === mount || pathname.startsWith(`${mount}${SEPARATOR}`);
}

/** Whether the table publishes `pathname` as one of its internal paths. */
export function publishesInternalPath(
  table: SentLinkTable,
  pathname: string,
): boolean {
  return internalPaths(table).some(
    (internal) => movePath(pathname, internal, internal) !== null,
  );
}
