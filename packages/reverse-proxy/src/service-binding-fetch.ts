import type { ServiceBindingFetcher } from "./adapters/service-binding";
import {
  buildForwardRequestInit,
  type ForwardRequestInit,
} from "./build-forward-request-init";
import { REVERSE_PROXY_DEFAULTS } from "./reverse-proxy-port";

/** The `fetch` shape `serviceBindingFetch` returns, assignable to a library's `fetcher` option. */
export type BindingFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// Only these reach the binding. workerd throws "Unsupported cache mode" on a
// `cache` it does not implement, and Next.js adds its own `next` field, so
// neither is ever handed to a Request or the binding.
function forwardedFields(init: RequestInit | undefined): RequestInit {
  return {
    method: init?.method,
    headers: init?.headers,
    body: init?.body,
    signal: init?.signal,
  };
}

function withBodyDuplex(init: RequestInit | undefined): RequestInit {
  const fields = forwardedFields(init);
  if (fields.body === undefined || fields.body === null) return fields;
  const streamed: ForwardRequestInit = { ...fields, duplex: "half" };
  return streamed;
}

/**
 * A drop-in `fetch` that sends every call through a Cloudflare service
 * binding instead of the network. Redirects come back as they are
 * (`redirect: "manual"`) unless the call passes another mode. `Host` and
 * hop-by-hop headers are dropped, so the bound Worker sees its own host.
 * The binding receives a URL string plus a plain init, never a `Request`,
 * which a binding can reject (cloudflare/workerd#6700).
 */
export function serviceBindingFetch(
  binding: ServiceBindingFetcher,
): BindingFetch {
  return (input, init) => {
    const request = new Request(input, withBodyDuplex(init));
    const forwarded = buildForwardRequestInit(request);
    // A followed redirect is re-dispatched to the bound Worker, not the
    // network, so a redirect to another origin would reach the wrong Worker.
    forwarded.redirect = init?.redirect ?? REVERSE_PROXY_DEFAULTS.redirectMode;
    return binding.fetch(request.url, forwarded);
  };
}
