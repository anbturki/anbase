export type SessionFetcher = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type SessionReaderConfig<TSession> = {
  sessionUrl: string;
  readCookieHeader: () => Promise<string>;
  /**
   * Turns a parsed response body into a session or `null` - validation and
   * any expiry/activity gate both belong here, since this is the only place
   * that has seen the real payload. Whatever auth library and session shape
   * a consumer uses stays out of this package entirely.
   */
  parse: (body: unknown) => TSession | null;
  /**
   * Defaults to the global `fetch`. On Cloudflare Workers pass a service
   * binding (`(input, init) => env.API.fetch(input, init)`) to reach the API
   * Worker without its public hostname.
   */
  fetcher?: SessionFetcher;
};

// Called through a wrapper, not stored bare: Workers rejects a detached
// `fetch` ("Illegal invocation"), and a test may swap the global later.
const globalFetch: SessionFetcher = (input, init) => fetch(input, init);

/**
 * The authoritative counterpart to `createAuthMiddleware`, which only checks
 * that a session cookie is *present* - a stale, revoked or expired cookie
 * satisfies that check too. This re-validates against `sessionUrl` on every
 * call; wrap the returned function in React's `cache` at the call site so a
 * layout and its page share one request instead of two.
 */
export function createSessionReader<TSession>(
  config: SessionReaderConfig<TSession>,
): () => Promise<TSession | null> {
  const fetcher = config.fetcher ?? globalFetch;
  return async function readSession(): Promise<TSession | null> {
    const cookieHeader = await config.readCookieHeader();
    if (cookieHeader === "") return null;

    const response = await fetcher(config.sessionUrl, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    });
    if (!response.ok) return null;

    return config.parse(await response.json());
  };
}
