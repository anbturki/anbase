import {
  buildForwardRequestInit,
  resolveForwardUrl,
} from "../build-forward-request-init";
import type {
  ReverseProxyOptions,
  ReverseProxyPort,
} from "../reverse-proxy-port";
import { stripResponseHopByHopHeaders } from "../strip-hop-by-hop-headers";

/** Works anywhere with a global `fetch` - Bun, Node, Deno. */
export function createFetchReverseProxy(
  target: string | URL,
  options?: ReverseProxyOptions,
): ReverseProxyPort {
  return {
    kind: "fetch",
    async forward(request) {
      const url = resolveForwardUrl(request, target, options?.resolveUrl);
      const init = buildForwardRequestInit(request, options);
      const response = await fetch(url, init);
      return stripResponseHopByHopHeaders(
        response,
        options?.additionalStrippedHeaders,
      );
    },
  };
}
