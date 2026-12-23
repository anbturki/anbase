import {
  SENT_LINK_CONFIG_ERROR_CODE,
  SentLinkConfigError,
} from "./config-error";
import { movePath } from "./path-pattern";
import type { SentLinkTable } from "./sent-link";

/** Allows every origin: sent as `Access-Control-Allow-Origin: *`, never with credentials. */
export const CORS_ANY_ORIGIN = "*";

/** Whether a request's `Origin` may read the response. */
export type CorsOriginMatcher = (origin: string) => boolean;

/**
 * Cross-origin access for forwarded entries a browser app calls with
 * `fetch()` (an OAuth token endpoint, say). No `Access-Control-Allow-Credentials`
 * is ever sent, so cookies never travel on these calls.
 */
export interface SentLinkCorsOptions {
  /** Table keys of forwarded entries that answer cross-origin calls. */
  readonly links: readonly string[];
  /** Origins allowed (`https://app.example`, or `*` alone), or a function deciding. */
  readonly origins: readonly string[] | CorsOriginMatcher;
  /** Request headers a preflight allows. */
  readonly allowedHeaders?: readonly string[];
  /** Response headers the calling script may read beyond the CORS-safelisted ones. */
  readonly exposedHeaders?: readonly string[];
  /** How long a browser may cache a preflight answer, in seconds. */
  readonly maxAgeSeconds?: number;
}

export const DEFAULT_SENT_LINK_CORS = {
  allowedHeaders: ["authorization", "content-type"],
  exposedHeaders: [],
  maxAgeSeconds: 600,
} as const satisfies Required<Omit<SentLinkCorsOptions, "links" | "origins">>;

export const CORS_HEADER = {
  origin: "origin",
  requestMethod: "access-control-request-method",
  allowOrigin: "access-control-allow-origin",
  allowMethods: "access-control-allow-methods",
  allowHeaders: "access-control-allow-headers",
  exposeHeaders: "access-control-expose-headers",
  maxAge: "access-control-max-age",
  vary: "vary",
} as const;

const PREFLIGHT_METHOD = "OPTIONS";
const NO_CONTENT = 204;

function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export interface CorsSettings {
  readonly patterns: readonly string[];
  readonly allows: CorsOriginMatcher;
  readonly anyOrigin: boolean;
  readonly allowedHeaders: readonly string[];
  readonly exposedHeaders: readonly string[];
  readonly maxAgeSeconds: number;
}

function checkOrigins(origins: readonly string[]): readonly string[] {
  if (origins.includes(CORS_ANY_ORIGIN) && origins.length > 1) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.corsAnyOriginNotAlone,
      `cors.origins lists ${CORS_ANY_ORIGIN} with other origins; use ${CORS_ANY_ORIGIN} alone or list each origin.`,
    );
  }
  return origins.map((origin) => {
    if (origin === CORS_ANY_ORIGIN) return origin;
    const parsed = originOf(origin);
    if (parsed !== origin) {
      throw new SentLinkConfigError(
        SENT_LINK_CONFIG_ERROR_CODE.corsInvalidOrigin,
        `cors.origins takes an http(s) origin with no path, trailing slash or default port, such as https://app.example, not "${origin}".`,
      );
    }
    return parsed;
  });
}

function checkHeaders(option: string, names: readonly string[]): string[] {
  for (const name of names) {
    if (!HEADER_NAME.test(name)) {
      throw new SentLinkConfigError(
        SENT_LINK_CONFIG_ERROR_CODE.corsInvalidHeader,
        `${option} lists "${name}", which is not a header name.`,
      );
    }
  }
  return names.map((name) => name.toLowerCase());
}

function checkMaxAge(value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.corsInvalidMaxAge,
      `cors.maxAgeSeconds must be a whole number of seconds, 0 or more, not ${value}.`,
    );
  }
  return value;
}

function publishedPatterns(
  table: SentLinkTable,
  keys: readonly string[],
): string[] {
  return keys.map((key) => {
    const link = Object.hasOwn(table, key) ? table[key] : undefined;
    if (link === undefined) {
      throw new SentLinkConfigError(
        SENT_LINK_CONFIG_ERROR_CODE.corsUnknownLink,
        `cors.links names "${key}", which the table does not have.`,
      );
    }
    if (link.internal === null) {
      throw new SentLinkConfigError(
        SENT_LINK_CONFIG_ERROR_CODE.corsPageLink,
        `cors.links names "${key}", a page; only forwarded entries answer cross-origin calls.`,
      );
    }
    return link.published;
  });
}

function originMatcher(origins: SentLinkCorsOptions["origins"]): {
  allows: CorsOriginMatcher;
  anyOrigin: boolean;
} {
  if (typeof origins === "function")
    return { allows: origins, anyOrigin: false };
  const listed = checkOrigins(origins);
  const anyOrigin = listed.includes(CORS_ANY_ORIGIN);
  return {
    allows: (origin) => anyOrigin || listed.includes(origin),
    anyOrigin,
  };
}

export function resolveCors(
  table: SentLinkTable,
  options: SentLinkCorsOptions | undefined,
): CorsSettings | null {
  if (options === undefined) return null;
  const defaults = DEFAULT_SENT_LINK_CORS;
  return {
    patterns: publishedPatterns(table, options.links),
    ...originMatcher(options.origins),
    allowedHeaders: checkHeaders(
      "cors.allowedHeaders",
      options.allowedHeaders ?? defaults.allowedHeaders,
    ),
    exposedHeaders: checkHeaders(
      "cors.exposedHeaders",
      options.exposedHeaders ?? defaults.exposedHeaders,
    ),
    maxAgeSeconds: checkMaxAge(options.maxAgeSeconds ?? defaults.maxAgeSeconds),
  };
}

/** A request to a CORS entry: its `Origin`, null when it sent none. */
export interface CorsRequest {
  readonly origin: string | null;
}

/** The request as a CORS entry sees it, or null when `pathname` is not one. */
export function corsRequest(
  cors: CorsSettings | null,
  request: Request,
  pathname: string,
): CorsRequest | null {
  if (cors === null) return null;
  const listed = cors.patterns.some(
    (pattern) => movePath(pathname, pattern, pattern) !== null,
  );
  if (!listed) return null;
  return { origin: request.headers.get(CORS_HEADER.origin) };
}

function allowOriginValue(cors: CorsSettings, origin: string): string {
  return cors.anyOrigin ? CORS_ANY_ORIGIN : origin;
}

/** The answer to a preflight the origin may make, or null to treat it as any other request. */
export function preflight(
  cors: CorsSettings,
  request: Request,
  origin: string,
  methods: readonly string[],
): Response | null {
  const requested = request.headers.get(CORS_HEADER.requestMethod);
  const isPreflight = request.method === PREFLIGHT_METHOD && requested !== null;
  if (!isPreflight || !cors.allows(origin)) return null;
  if (!methods.includes(requested.toUpperCase())) return null;
  const headers = new Headers({
    [CORS_HEADER.allowOrigin]: allowOriginValue(cors, origin),
    [CORS_HEADER.allowMethods]: methods.join(", "),
    [CORS_HEADER.maxAge]: String(cors.maxAgeSeconds),
    [CORS_HEADER.vary]: CORS_HEADER.origin,
  });
  if (cors.allowedHeaders.length) {
    headers.set(CORS_HEADER.allowHeaders, cors.allowedHeaders.join(", "));
  }
  return new Response(null, { status: NO_CONTENT, headers });
}

/**
 * `response` with the CORS headers an allowed origin needs, and `Vary: Origin`
 * on every answer from a CORS entry, with or without an `Origin`, so a cache
 * never serves one origin's answer to another.
 */
export function withCorsHeaders(
  cors: CorsSettings,
  response: Response,
  origin: string | null,
): Response {
  const headers = new Headers(response.headers);
  headers.append(CORS_HEADER.vary, CORS_HEADER.origin);
  if (origin !== null && cors.allows(origin)) {
    headers.set(CORS_HEADER.allowOrigin, allowOriginValue(cors, origin));
    if (cors.exposedHeaders.length) {
      headers.set(CORS_HEADER.exposeHeaders, cors.exposedHeaders.join(", "));
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
