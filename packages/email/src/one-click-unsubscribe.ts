export const LIST_UNSUBSCRIBE_HEADER = "List-Unsubscribe";
export const LIST_UNSUBSCRIBE_POST_HEADER = "List-Unsubscribe-Post";

/**
 * The only value RFC 8058 defines for this header. A receiver treats anything
 * else as absent, which is indistinguishable from not having implemented
 * one-click at all.
 */
export const LIST_UNSUBSCRIBE_POST_VALUE = "List-Unsubscribe=One-Click";

export class InvalidUnsubscribeUrlError extends Error {
  constructor(url: string, reason: string) {
    super(`One-click unsubscribe URL is ${reason}: ${url}`);
    this.name = "InvalidUnsubscribeUrlError";
  }
}

/**
 * Builds both headers RFC 8058 requires together, because sending one without
 * the other is not partial compliance - a `List-Unsubscribe` with no
 * `List-Unsubscribe-Post` is just the older mailto/URL header, and the
 * one-click behaviour never activates.
 *
 * The HTTPS check is here rather than in the transport because nothing else
 * performs it. RFC 8058 section 3.1 is unambiguous - "The List-Unsubscribe
 * header field MUST contain one HTTPS URI" - but a live probe against
 * Cloudflare's Email Service accepted a plain `http://` URI and queued the
 * message, despite its own documentation claiming non-TLS URIs are rejected.
 * A non-compliant header therefore reaches the recipient silently, which is
 * the failure this exists to make impossible.
 */
export function oneClickUnsubscribeHeaders(
  url: string,
): Record<string, string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new InvalidUnsubscribeUrlError(url, "not a valid absolute URL");
  }

  if (parsed.protocol !== "https:") {
    throw new InvalidUnsubscribeUrlError(
      url,
      "not HTTPS, which RFC 8058 requires for the one-click POST target",
    );
  }

  return {
    [LIST_UNSUBSCRIBE_HEADER]: `<${parsed.toString()}>`,
    [LIST_UNSUBSCRIBE_POST_HEADER]: LIST_UNSUBSCRIBE_POST_VALUE,
  };
}
