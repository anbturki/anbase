import { ApiError } from "../response-unwrap-port";
import type { ServerFetchPort } from "../server-fetch-port";

export const SERVER_FETCH_ERROR_CODES = {
  crossOrigin: "SERVER_FETCH_CROSS_ORIGIN",
  invalidOrigin: "SERVER_FETCH_INVALID_ORIGIN",
  status: "SERVER_FETCH_STATUS",
  timeout: "SERVER_FETCH_TIMEOUT",
  network: "SERVER_FETCH_NETWORK",
  invalidBody: "SERVER_FETCH_INVALID_BODY",
} as const;

export type ServerFetchErrorCode =
  (typeof SERVER_FETCH_ERROR_CODES)[keyof typeof SERVER_FETCH_ERROR_CODES];

const SERVER_FETCH_ERROR_CODE_SET: ReadonlySet<string> = new Set(
  Object.values(SERVER_FETCH_ERROR_CODES),
);

/** Narrows an `ApiError.code` (`string | undefined`) to a `ServerFetchErrorCode`. */
export function isServerFetchErrorCode(
  code: string | undefined,
): code is ServerFetchErrorCode {
  return code !== undefined && SERVER_FETCH_ERROR_CODE_SET.has(code);
}

const ALLOWED_ORIGIN_PROTOCOLS = new Set(["http:", "https:"]);

export const COOKIE_FORWARDING_FETCHER_DEFAULTS = {
  cache: "no-store",
  method: "GET",
  accept: "application/json",
  redirect: "manual",
} as const satisfies {
  cache: RequestCache;
  method: string;
  accept: string;
  redirect: RequestRedirect;
};

export interface CookieForwardingFetcherConfig {
  /** The API origin every path resolves against, e.g. `https://example.com`. */
  origin: string;
  /** Returns the incoming request's `Cookie` header, e.g. built from `next/headers`' `cookies()`. */
  readCookieHeader: () => string | undefined | Promise<string | undefined>;
  cache?: RequestCache;
  /** Aborts a request that takes longer; unset waits as long as `fetch` does. */
  timeoutMs?: number;
  /**
   * The `fetch` to call: a Worker service binding's fetch, or a test double.
   * Pass a bound function (`env.API.fetch.bind(env.API)`), since it is
   * called detached from any object and a service binding's `fetch` needs
   * its own `this`.
   */
  fetch?: typeof fetch;
  /**
   * Extra request headers (a correlation id, a bearer token, an account id).
   * The forwarded cookie header always wins over an entry of the same name.
   */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Reads the response body. Default: `response.json()`. */
  parse?: (response: Response) => Promise<unknown>;
  /**
   * Forward only these cookies, by name. Unset forwards the whole incoming
   * `Cookie` header - set this when `origin` is a different registrable
   * domain than the web app, so unrelated cookies (analytics, CSRF tokens
   * for other apps) never reach the API.
   */
  cookieNames?: readonly string[];
}

function invalidOrigin(value: string): never {
  throw new ApiError(
    `origin takes a bare http(s) origin with no credentials, such as https://example.com, not ${value}.`,
    { code: SERVER_FETCH_ERROR_CODES.invalidOrigin },
  );
}

function parseOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    invalidOrigin(value);
  }
  const isBareOrigin =
    url.pathname === "/" && url.search === "" && url.hash === "";
  if (
    !isBareOrigin ||
    !ALLOWED_ORIGIN_PROTOCOLS.has(url.protocol) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    invalidOrigin(value);
  }
  return url.origin;
}

function filterCookieHeader(
  cookieHeader: string,
  cookieNames: readonly string[],
): string {
  const allowed = new Set(cookieNames);
  return cookieHeader
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => allowed.has(pair.split("=", 1)[0] ?? ""))
    .join("; ");
}

function timeoutSignal(timeoutMs: number | undefined): AbortSignal | undefined {
  if (timeoutMs === undefined) {
    return undefined;
  }
  return AbortSignal.timeout(timeoutMs);
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

async function resolveHeaders(
  config: CookieForwardingFetcherConfig,
): Promise<Headers> {
  const extra =
    typeof config.headers === "function"
      ? await config.headers()
      : config.headers;
  const headers = new Headers(extra);
  if (!headers.has("accept")) {
    headers.set("accept", COOKIE_FORWARDING_FETCHER_DEFAULTS.accept);
  }
  const cookie = await config.readCookieHeader();
  const filtered =
    cookie !== undefined && config.cookieNames !== undefined
      ? filterCookieHeader(cookie, config.cookieNames)
      : cookie;
  if (filtered !== undefined && filtered !== "") {
    headers.set("cookie", filtered);
  }
  return headers;
}

export function cookieForwardingFetcher(
  config: CookieForwardingFetcherConfig,
): ServerFetchPort {
  const origin = parseOrigin(config.origin);
  const cache = config.cache ?? COOKIE_FORWARDING_FETCHER_DEFAULTS.cache;
  const send = config.fetch ?? fetch;
  const parse = config.parse ?? ((response: Response) => response.json());

  return {
    async fetch(path: string): Promise<unknown> {
      const url = new URL(path, origin);
      if (url.origin !== origin) {
        throw new ApiError(`Refusing to send cookies to ${url.origin}.`, {
          code: SERVER_FETCH_ERROR_CODES.crossOrigin,
        });
      }
      const headers = await resolveHeaders(config);
      let response: Response;
      try {
        response = await send(url, {
          method: COOKIE_FORWARDING_FETCHER_DEFAULTS.method,
          headers,
          cache,
          redirect: COOKIE_FORWARDING_FETCHER_DEFAULTS.redirect,
          signal: timeoutSignal(config.timeoutMs),
        });
      } catch (error) {
        if (isTimeoutError(error)) {
          throw new ApiError(`The request to ${url} timed out.`, {
            code: SERVER_FETCH_ERROR_CODES.timeout,
          });
        }
        const message = error instanceof Error ? error.message : String(error);
        throw new ApiError(`The request to ${url} failed: ${message}`, {
          code: SERVER_FETCH_ERROR_CODES.network,
        });
      }
      if (!response.ok) {
        throw new ApiError(`The API answered ${response.status}.`, {
          status: response.status,
          code: SERVER_FETCH_ERROR_CODES.status,
        });
      }
      try {
        return await parse(response);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new ApiError(`Could not read the response body: ${message}`, {
          status: response.status,
          code: SERVER_FETCH_ERROR_CODES.invalidBody,
        });
      }
    },
  };
}
