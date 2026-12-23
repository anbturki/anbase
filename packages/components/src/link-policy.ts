import { DEFAULT_MARKDOWN, MARKDOWN_DIRECTIONS } from "./markdown/constants";

// Streamdown-free view of the Markdown defaults, so a renderer or editor that
// does not load the markdown subpath shares one link policy and one set of
// text directions with it.
export const DEFAULT_LINK_POLICY = {
  protocols: DEFAULT_MARKDOWN.linkProtocols,
  relativeLinks: DEFAULT_MARKDOWN.relativeLinks,
  rel: DEFAULT_MARKDOWN.linkRel,
  target: DEFAULT_MARKDOWN.linkTarget,
} as const;

export const TEXT_DIRECTIONS = MARKDOWN_DIRECTIONS;
export type TextDirection = (typeof TEXT_DIRECTIONS)[number];
export const TEXT_DIRECTION: { readonly [D in TextDirection]: D } = {
  auto: "auto",
  ltr: "ltr",
  rtl: "rtl",
};

export interface LinkPolicy {
  protocols: readonly string[];
  relativeLinks: boolean;
}

// Relative URLs are resolved against this reserved (.invalid, RFC 2606)
// origin, so no allow-list entry a consumer writes can ever match one by
// accident.
export const RELATIVE_BASE_ORIGIN = "https://relative.invalid";
const RELATIVE_BASE = `${RELATIVE_BASE_ORIGIN}/`;
const FRAGMENT = "#";
const PATH_RELATIVE = /^(\/(?!\/)|\.\.?\/)/;
const TRAILING_COLON = /:$/;

export function normalizeProtocols(protocols: readonly string[]): string[] {
  return protocols.map((protocol) =>
    protocol.trim().toLowerCase().replace(TRAILING_COLON, ""),
  );
}

export function protocolSet(protocols: readonly string[]): ReadonlySet<string> {
  return new Set(
    normalizeProtocols(protocols).map((protocol) => `${protocol}:`),
  );
}

export function parseAbsoluteUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

// The WHATWG URL parser is the one the browser follows the link with, so
// "java\tscript:", leading control characters and mixed case all resolve to
// the scheme that would actually run.
export function isAllowedAbsoluteUrl(
  url: string,
  allowed: ReadonlySet<string>,
): boolean {
  const parsed = parseAbsoluteUrl(url);
  if (parsed === null || parsed.origin === RELATIVE_BASE_ORIGIN) return false;
  return allowed.has(parsed.protocol);
}

// A browser reads "\" as "/" and drops tabs and newlines, so "/\evil.test"
// and "/\t/evil.test" are protocol-relative: only a path that still resolves
// to the same origin counts as relative.
export function isSameOriginPath(href: string): boolean {
  if (!PATH_RELATIVE.test(href)) return false;
  try {
    return new URL(href, RELATIVE_BASE).origin === RELATIVE_BASE_ORIGIN;
  } catch {
    return false;
  }
}

export function isAllowedHref(
  href: string,
  policy: LinkPolicy,
  allowed: ReadonlySet<string> = protocolSet(policy.protocols),
): boolean {
  if (href.startsWith(FRAGMENT)) return true;
  if (PATH_RELATIVE.test(href)) {
    return policy.relativeLinks && isSameOriginPath(href);
  }
  return isAllowedAbsoluteUrl(href, allowed);
}

const OPENER = "opener";
const NO_OPENER = "noopener";
const NO_REFERRER = "noreferrer";
const REL_SEPARATOR = /\s+/;

// Mirrors what the same `rel` does on an anchor: a new-tab anchor is
// `noopener` unless rel says `opener`, and an explicit `noopener` or
// `noreferrer` wins over `opener`.
export function windowFeatures(rel: string): string {
  const tokens = new Set(rel.toLowerCase().split(REL_SEPARATOR));
  const keepsOpener =
    tokens.has(OPENER) && !tokens.has(NO_OPENER) && !tokens.has(NO_REFERRER);
  const features: string[] = [];
  if (!keepsOpener) features.push(NO_OPENER);
  if (tokens.has(NO_REFERRER)) features.push(NO_REFERRER);
  return features.join(",");
}
