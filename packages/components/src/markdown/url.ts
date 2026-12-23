import type { UrlTransform } from "streamdown";
import {
  isAllowedAbsoluteUrl,
  isAllowedHref,
  normalizeProtocols,
  parseAbsoluteUrl,
  protocolSet,
} from "../link-policy";
import {
  MARKDOWN_BLOCKED_IMAGE_PROTOCOLS,
  MARKDOWN_WEB_PROTOCOLS,
} from "./constants";

export { normalizeProtocols, RELATIVE_BASE_ORIGIN } from "../link-policy";

const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:/i;
const BLOCKED_IMAGE_PROTOCOLS = new Set<string>(
  MARKDOWN_BLOCKED_IMAGE_PROTOCOLS,
);
const WEB_PROTOCOLS = protocolSet(MARKDOWN_WEB_PROTOCOLS);

// rehype-harden already rejects every data: image; filtering here too keeps
// sanitize and the url transform from relying on that one layer.
export function imageProtocolsOf(protocols: readonly string[]): string[] {
  return normalizeProtocols(protocols).filter(
    (protocol) => !BLOCKED_IMAGE_PROTOCOLS.has(protocol),
  );
}

export function isAbsoluteUrl(url: string): boolean {
  return ABSOLUTE_URL.test(url);
}

export function isWebUrl(url: string): boolean {
  const parsed = parseAbsoluteUrl(url);
  return parsed !== null && WEB_PROTOCOLS.has(parsed.protocol);
}

// The last gate: runs after every rehype plugin, on the final attribute value.
export function createUrlTransform(
  linkProtocols: readonly string[],
  imageProtocols: readonly string[],
  relativeLinks: boolean,
): UrlTransform {
  const policy = { protocols: linkProtocols, relativeLinks };
  const links = protocolSet(linkProtocols);
  const images = protocolSet(imageProtocolsOf(imageProtocols));
  return (url, key) => {
    const allowed =
      key === "src"
        ? isAllowedAbsoluteUrl(url, images)
        : isAllowedHref(url, policy, links);
    return allowed ? url : "";
  };
}
