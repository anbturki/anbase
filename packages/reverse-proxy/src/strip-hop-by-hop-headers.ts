/**
 * RFC 9110 §7.6.1's own removal list, verbatim: `Proxy-Connection`,
 * `Keep-Alive`, `TE`, `Transfer-Encoding`, `Upgrade`. `Connection` itself is
 * handled separately below (remove the names its value lists, then remove
 * the field), so it is not repeated here.
 */
const CONNECTION_SECTION_HEADERS = [
  "proxy-connection",
  "keep-alive",
  "te",
  "transfer-encoding",
  "upgrade",
] as const;

/**
 * §11.7.1/§11.7.2 - hop-scoped for a different reason than §7.6.1 (proxy
 * authentication, not connection management), but still not forwarded by a
 * transparent proxy that isn't itself demanding proxy auth.
 */
const PROXY_AUTH_HEADERS = [
  "proxy-authenticate",
  "proxy-authorization",
] as const;

/**
 * `Trailer` (§6.6.2) is deliberately absent: it is end-to-end metadata
 * describing trailer fields still to come, not a hop-by-hop directive - RFC
 * 9110's own §7.6.1 removal list does not include it, despite several
 * secondary sources (and an earlier draft of the reference implementation
 * this port is based on) treating it as hop-by-hop.
 */
const HOP_BY_HOP_HEADERS = [
  ...CONNECTION_SECTION_HEADERS,
  ...PROXY_AUTH_HEADERS,
] as const;

function namesFromConnectionHeader(headers: Headers): readonly string[] {
  const value = headers.get("connection");
  if (value === null) {
    return [];
  }
  return value
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== "");
}

export function stripHopByHopHeaders(
  headers: Headers,
  additionalStrippedHeaders: readonly string[] = [],
): Headers {
  const stripped = new Headers(headers);

  for (const name of namesFromConnectionHeader(headers)) {
    stripped.delete(name);
  }
  stripped.delete("connection");

  for (const name of HOP_BY_HOP_HEADERS) {
    stripped.delete(name);
  }
  for (const name of additionalStrippedHeaders) {
    stripped.delete(name);
  }

  return stripped;
}

/**
 * RFC 9110 §7.6.1/§5.1 apply to "a message," not just a request - a proxy is
 * expected to strip these symmetrically on the way back. `Response.headers`
 * is read-only after construction, so this rebuilds the response rather than
 * mutating one in place.
 */
export function stripResponseHopByHopHeaders(
  response: Response,
  additionalStrippedHeaders?: readonly string[],
): Response {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: stripHopByHopHeaders(response.headers, additionalStrippedHeaders),
  });
}
