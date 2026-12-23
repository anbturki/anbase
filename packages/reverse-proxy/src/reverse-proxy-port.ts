/** Every adapter this package ships; `node-http` is imported from `@anbase/reverse-proxy/node`. */
export const REVERSE_PROXY_ADAPTERS = [
  "fetch",
  "node-http",
  "service-binding",
] as const;
export type ReverseProxyAdapter = (typeof REVERSE_PROXY_ADAPTERS)[number];

export interface ReverseProxyPort {
  /** Ties the port back to `REVERSE_PROXY_ADAPTERS`: an adapter not listed there fails `tsc`. */
  readonly kind: ReverseProxyAdapter;
  forward(request: Request): Promise<Response>;
}

export const REDIRECT_MODES = ["manual", "follow"] as const;
export type RedirectMode = (typeof REDIRECT_MODES)[number];

export interface ReverseProxyOptions {
  /**
   * `fetch()` defaults to following a 3xx itself, so the original caller never
   * sees it and can't act on it - wrong for a transparent proxy. `"manual"` is
   * the correct default; a consumer that genuinely wants the proxy to resolve
   * redirects on the backend's behalf can opt into `"follow"`.
   */
  redirectMode?: RedirectMode;
  /**
   * Escape hatch for a caller-supplied URL correction step, run before the
   * request is rebuilt - e.g. a framework-specific URL quirk. Keeps this port
   * free of any framework knowledge; the caller composes it in.
   */
  resolveUrl?: (request: Request) => string;
  /** Extra header names to strip beyond the RFC 9110 hop-by-hop set. */
  additionalStrippedHeaders?: readonly string[];
}

export const REVERSE_PROXY_DEFAULTS = {
  redirectMode: "manual",
} as const satisfies Required<Pick<ReverseProxyOptions, "redirectMode">>;
