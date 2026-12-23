import {
  buildForwardRequestInit,
  resolveForwardUrl,
} from "../build-forward-request-init";
import type {
  ReverseProxyOptions,
  ReverseProxyPort,
} from "../reverse-proxy-port";
import { stripResponseHopByHopHeaders } from "../strip-hop-by-hop-headers";

/**
 * Structurally identical to Cloudflare's own `Fetcher` type
 * (`@cloudflare/workers-types`' `fetch(input: RequestInfo | URL, init?:
 * RequestInit): Promise<Response>`) without depending on that package - a
 * real Workers service binding satisfies this by TypeScript's own structural
 * typing, and a consumer who already has `@cloudflare/workers-types`
 * installed can pass its `Fetcher` straight through.
 */
export interface ServiceBindingFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

/**
 * Passes a URL string plus a plain `RequestInit`, never the original
 * `Request` - a framework-wrapped `Request` (a `Proxy`, not a native
 * same-realm `Request`) passed directly to a service binding's `fetch()`
 * throws `"Invalid URL: [object Request]"` on Cloudflare specifically
 * (open upstream, cloudflare/workerd#6700, unresolved as of this writing).
 * This sidesteps it regardless of how that thread settles.
 */
export function createServiceBindingReverseProxy(
  binding: ServiceBindingFetcher,
  options?: ReverseProxyOptions,
): ReverseProxyPort {
  return {
    kind: "service-binding",
    async forward(request) {
      const url = resolveForwardUrl(request, undefined, options?.resolveUrl);
      const init = buildForwardRequestInit(request, options);
      const response = await binding.fetch(url, init);
      return stripResponseHopByHopHeaders(
        response,
        options?.additionalStrippedHeaders,
      );
    },
  };
}
