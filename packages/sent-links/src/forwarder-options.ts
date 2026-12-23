import type { ReverseProxyPort } from "@anbase/reverse-proxy";
import {
  SENT_LINK_CONFIG_ERROR_CODE,
  SentLinkConfigError,
} from "./config-error";
import type { SentLinkCorsOptions } from "./cors";
import { FORM_REFUSAL_STATUS, type FormRefusal } from "./form-forward";
import {
  DEFAULT_FORWARDED_METHODS,
  DEFAULT_PROBE_METHODS,
} from "./forwarded-methods";
import {
  isSentLinkLocationMode,
  SENT_LINK_LOCATION_MODE,
  SENT_LINK_LOCATION_MODES,
  type SentLinkLocationMode,
} from "./location-modes";
import { httpOrigin } from "./origins";
import {
  type InternalPathMatcher,
  isUnmappedRedirect,
  UNMAPPED_REDIRECT,
  UNMAPPED_REDIRECTS,
  type UnmappedRedirect,
} from "./unmapped-redirects";

export { DEFAULT_FORWARDED_METHODS, DEFAULT_PROBE_METHODS };

type Handler = (request: Request) => Response | Promise<Response>;
/** Answers a method neither forwarded nor a probe; `allowed` is what the entry takes. */
export type NotAllowedHandler = (
  request: Request,
  allowed: readonly string[],
) => Response | Promise<Response>;
/** Answers a refused `form-as-query` request; `reason` says why it was refused. */
export type RefusedFormHandler = (
  request: Request,
  reason: FormRefusal,
) => Response | Promise<Response>;
/** Answers a refused redirect to an unpublished internal path; `location` is the api's. */
export type RefusedRedirectHandler = (
  request: Request,
  location: string,
) => Response | Promise<Response>;

export interface SentLinkForwarderOptions {
  /** Carries the request to the internal endpoint. Keep its redirects manual, or Set-Cookie on a redirect is lost. */
  readonly proxy: ReverseProxyPort;
  /**
   * The api origin internal URLs are built on. Keep it equal to the origin
   * `proxy` targets: a fetch adapter swaps in its own target origin, so a
   * different value here only changes which redirects count as the api's.
   */
  readonly apiOrigin: string;
  /** More origins the same api answers on (its public URL), whose redirects move like `apiOrigin`'s. */
  readonly extraApiOrigins?: readonly string[];
  readonly location?: SentLinkLocationMode;
  /** Response headers relayed besides Location and every Set-Cookie, which always are. */
  readonly relayedHeaders?: readonly string[];
  /** The URL the browser asked for, when a platform rewrites `request.url` before the handler sees it. */
  readonly requestUrl?: (request: Request) => string;
  /** The origin redirects move to; by default the origin of `requestUrl`, which follows the Host header. */
  readonly webOrigin?: string;
  /** Methods sent to the internal endpoint. */
  readonly forwardedMethods?: readonly string[];
  /** Methods answered 204 here and never forwarded, so a probe cannot spend a one-time link. */
  readonly probeMethods?: readonly string[];
  /** Answers a path with no forwarded entry, e.g. to fall through to another handler. */
  readonly onUnmatched?: Handler;
  /** Answers a `probeMethods` request without forwarding it. Default: 204, empty. */
  readonly onProbe?: Handler;
  /** Answers any other method. Default: 405 with an `Allow` header. */
  readonly onNotAllowed?: NotAllowedHandler;
  /** What a redirect to an internal path the table does not publish becomes. */
  readonly unmappedRedirects?: UnmappedRedirect;
  /** Which api paths count as internal; by default those under the table's shared internal mount. */
  readonly isInternalPath?: InternalPathMatcher;
  /** Answers a refused or unreadable api redirect. Default: 502, empty. Never echo `location` into the answer: it is the api's internal URL. */
  readonly onRefusedRedirect?: RefusedRedirectHandler;
  /** Cross-origin access for entries a browser app calls with fetch(). Default: none. */
  readonly cors?: SentLinkCorsOptions;
  /** Answers a refused `form-as-query` request. Default: 403 cross-site, 415 unsupported type, 413 too large. */
  readonly onRefusedForm?: RefusedFormHandler;
  /** The largest form body a `form-as-query` entry reads, in bytes; a larger one is refused as too large. */
  readonly maxFormBytes?: number;
}

const NOT_FOUND = 404;
const NO_CONTENT = 204;
const METHOD_NOT_ALLOWED = 405;
const BAD_GATEWAY = 502;
const ALLOW_HEADER = "allow";

type NoDefaultOption =
  | "proxy"
  | "apiOrigin"
  | "extraApiOrigins"
  | "webOrigin"
  | "isInternalPath"
  | "cors";

export const DEFAULT_SENT_LINK_FORWARDER_OPTIONS = {
  location: SENT_LINK_LOCATION_MODE.rewriteToWeb,
  // fetch decodes the body, so content-encoding and content-length are not relayed.
  relayedHeaders: ["content-type", "cache-control"],
  requestUrl: (request: Request): string => request.url,
  forwardedMethods: DEFAULT_FORWARDED_METHODS,
  probeMethods: DEFAULT_PROBE_METHODS,
  onUnmatched: (): Response => new Response(null, { status: NOT_FOUND }),
  onProbe: (): Response => new Response(null, { status: NO_CONTENT }),
  onNotAllowed: (_request: Request, allowed: readonly string[]): Response =>
    new Response(null, {
      status: METHOD_NOT_ALLOWED,
      headers: { [ALLOW_HEADER]: allowed.join(", ") },
    }),
  unmappedRedirects: UNMAPPED_REDIRECT.keep,
  onRefusedRedirect: (): Response =>
    new Response(null, { status: BAD_GATEWAY }),
  onRefusedForm: (_request: Request, reason: FormRefusal): Response =>
    new Response(null, { status: FORM_REFUSAL_STATUS[reason] }),
  maxFormBytes: 8192,
} as const satisfies Required<Omit<SentLinkForwarderOptions, NoDefaultOption>>;

export const LOCATION_HEADER = "location";
export const SET_COOKIE_HEADER = "set-cookie";
const ALWAYS_RELAYED: readonly string[] = [LOCATION_HEADER, SET_COOKIE_HEADER];

export interface ForwarderSettings {
  readonly proxy: ReverseProxyPort;
  readonly apiOrigin: string;
  readonly apiOrigins: readonly string[];
  readonly location: SentLinkLocationMode;
  readonly relayedHeaders: readonly string[];
  readonly requestUrl: (request: Request) => string;
  readonly webOrigin: string | undefined;
  readonly forwardedMethods: readonly string[];
  readonly probeMethods: readonly string[];
  readonly onUnmatched: Handler;
  readonly onProbe: Handler;
  readonly onNotAllowed: NotAllowedHandler;
  readonly unmappedRedirects: UnmappedRedirect;
  readonly isInternalPath: InternalPathMatcher | undefined;
  readonly onRefusedRedirect: RefusedRedirectHandler;
  readonly onRefusedForm: RefusedFormHandler;
  readonly maxFormBytes: number;
}

function checkMaxFormBytes(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.invalidMaxFormBytes,
      `maxFormBytes must be a positive whole number of bytes, not ${value}.`,
    );
  }
  return value;
}

function extraOrigins(urls: readonly string[]): string[] {
  return urls.map((url) => httpOrigin("extraApiOrigins", url));
}

function webOriginOf(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  return httpOrigin("webOrigin", url);
}

function checkRelayedHeaders(names: readonly string[]): string[] {
  const lower = names.map((name) => name.toLowerCase());
  const reserved = lower.filter((name) => ALWAYS_RELAYED.includes(name));
  if (reserved.length) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.reservedRelayedHeader,
      `relayedHeaders cannot list ${reserved.join(", ")}: Location and every Set-Cookie are always relayed.`,
    );
  }
  return lower;
}

function checkLocation(mode: string): SentLinkLocationMode {
  if (!isSentLinkLocationMode(mode)) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.invalidLocationMode,
      `location must be one of ${SENT_LINK_LOCATION_MODES.join(", ")}, not "${mode}".`,
    );
  }
  return mode;
}

function checkUnmappedRedirects(mode: string): UnmappedRedirect {
  if (!isUnmappedRedirect(mode)) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.invalidUnmappedRedirects,
      `unmappedRedirects must be one of ${UNMAPPED_REDIRECTS.join(", ")}, not "${mode}".`,
    );
  }
  return mode;
}

function upper(methods: readonly string[]): string[] {
  return [...new Set(methods.map((method) => method.toUpperCase()))];
}

function checkMethods(forwarded: string[], probes: string[]): void {
  const both = forwarded.filter((method) => probes.includes(method));
  if (both.length) {
    throw new SentLinkConfigError(
      SENT_LINK_CONFIG_ERROR_CODE.methodForwardedAndProbed,
      `${both.join(", ")} cannot be both forwarded and a probe: list each method in forwardedMethods or probeMethods, not both.`,
    );
  }
}

export function resolveForwarderOptions(
  options: SentLinkForwarderOptions,
): ForwarderSettings {
  const defaults = DEFAULT_SENT_LINK_FORWARDER_OPTIONS;
  const apiOrigin = httpOrigin("apiOrigin", options.apiOrigin);
  const extra = extraOrigins(options.extraApiOrigins ?? []);
  const forwardedMethods = upper(
    options.forwardedMethods ?? defaults.forwardedMethods,
  );
  const probeMethods = upper(options.probeMethods ?? defaults.probeMethods);
  checkMethods(forwardedMethods, probeMethods);
  return {
    proxy: options.proxy,
    apiOrigin,
    apiOrigins: [...new Set([apiOrigin, ...extra])],
    location: checkLocation(options.location ?? defaults.location),
    relayedHeaders: checkRelayedHeaders(
      options.relayedHeaders ?? defaults.relayedHeaders,
    ),
    requestUrl: options.requestUrl ?? defaults.requestUrl,
    webOrigin: webOriginOf(options.webOrigin),
    forwardedMethods,
    probeMethods,
    onUnmatched: options.onUnmatched ?? defaults.onUnmatched,
    onProbe: options.onProbe ?? defaults.onProbe,
    onNotAllowed: options.onNotAllowed ?? defaults.onNotAllowed,
    unmappedRedirects: checkUnmappedRedirects(
      options.unmappedRedirects ?? defaults.unmappedRedirects,
    ),
    isInternalPath: options.isInternalPath,
    onRefusedRedirect: options.onRefusedRedirect ?? defaults.onRefusedRedirect,
    onRefusedForm: options.onRefusedForm ?? defaults.onRefusedForm,
    maxFormBytes: checkMaxFormBytes(
      options.maxFormBytes ?? defaults.maxFormBytes,
    ),
  };
}
