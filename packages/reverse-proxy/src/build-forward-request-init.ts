import {
  REVERSE_PROXY_DEFAULTS,
  type RedirectMode,
} from "./reverse-proxy-port";
import { stripHopByHopHeaders } from "./strip-hop-by-hop-headers";

const BODYLESS_METHODS = new Set(["GET", "HEAD"]);

/**
 * A server-side `fetch()` (Bun, undici, workerd) is not a browser fetch - the
 * browser's own forbidden-header-name list (which includes `Host`) governs
 * page script, not these runtimes, and none of them silently ignore an
 * explicit `Host`. It has to be removed here, or the new backend receives a
 * `Host` claiming to be the original inbound hostname rather than its own.
 * Not part of `stripHopByHopHeaders` - `Host` isn't hop-by-hop by the RFC,
 * this step exists only because the request is being rebuilt under a
 * different target, which a caller of that function alone may not be doing.
 */
function stripHost(headers: Headers): Headers {
  headers.delete("host");
  return headers;
}

export type ForwardRequestInit = RequestInit & { duplex?: "half" };

export interface BuildForwardRequestInitOptions {
  additionalStrippedHeaders?: readonly string[];
  redirectMode?: RedirectMode;
}

/**
 * Everything shared between adapters when turning an inbound `Request` into
 * the options for an outgoing one - never the outgoing URL, which is each
 * adapter's own concern (a target origin for `fetch`, nothing at all for a
 * same-worker service binding).
 */
export function buildForwardRequestInit(
  request: Request,
  options?: BuildForwardRequestInitOptions,
): ForwardRequestInit {
  const headers = stripHost(
    stripHopByHopHeaders(request.headers, options?.additionalStrippedHeaders),
  );

  const init: ForwardRequestInit = {
    method: request.method,
    headers,
    redirect: options?.redirectMode ?? REVERSE_PROXY_DEFAULTS.redirectMode,
    signal: request.signal,
  };

  if (!BODYLESS_METHODS.has(request.method)) {
    init.body = request.body;
    init.duplex = "half";
  }

  return init;
}

/**
 * Only `targetOrigin`'s origin is used - the inbound request's path and
 * query always win, so any path component on `targetOrigin` itself is
 * dropped (an absolute path resolved against a base URL replaces the base's
 * own path, per the URL standard). A consumer that needs to mount under a
 * base path needs `resolveUrl`, not a `targetOrigin` with a path on it.
 */
export function resolveForwardUrl(
  request: Request,
  targetOrigin?: string | URL,
  resolveUrl?: (request: Request) => string,
): string {
  if (resolveUrl) {
    return resolveUrl(request);
  }
  if (targetOrigin === undefined) {
    return request.url;
  }

  const requestUrl = new URL(request.url);
  return new URL(
    `${requestUrl.pathname}${requestUrl.search}`,
    targetOrigin,
  ).toString();
}
