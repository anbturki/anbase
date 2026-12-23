import { buildForwardRequestInit } from "@anbase/reverse-proxy";
import {
  type CorsRequest,
  type CorsSettings,
  corsRequest,
  preflight,
  resolveCors,
  withCorsHeaders,
} from "./cors";
import {
  FORM_METHOD,
  FORM_REFUSAL,
  formAsGet,
  isSameOriginForm,
  isUrlencodedForm,
  readLimited,
} from "./form-forward";
import { SENT_LINK_FORWARD } from "./forward-modes";
import {
  type ForwarderSettings,
  LOCATION_HEADER,
  resolveForwarderOptions,
  SET_COOKIE_HEADER,
  type SentLinkForwarderOptions,
} from "./forwarder-options";
import {
  SENT_LINK_LOCATION_MODE,
  type SentLinkLocationMode,
} from "./location-modes";
import { landedPath, movesToWeb, parseLocation } from "./published-location";
import type { SentLinks, SentLinkTable, SentLinkTarget } from "./sent-link";
import {
  defaultInternalPathMatcher,
  type InternalPathMatcher,
  publishesInternalPath,
  UNMAPPED_REDIRECT,
} from "./unmapped-redirects";

interface Redirect {
  readonly location: string;
  readonly webOrigin: string;
  readonly target: string;
}

type MoveLocation = (redirect: Redirect) => string;

function locationMovers<T extends SentLinkTable>(
  links: SentLinks<T>,
  apiOrigins: readonly string[],
): Record<SentLinkLocationMode, MoveLocation> {
  return {
    [SENT_LINK_LOCATION_MODE.rewriteToWeb]: ({ location, webOrigin, target }) =>
      links.publishedLocation(location, apiOrigins, webOrigin, target),
    [SENT_LINK_LOCATION_MODE.passThrough]: ({ location }) => location,
  };
}

function relay(
  upstream: Response,
  settings: ForwarderSettings,
  location: string | null,
): Response {
  const headers = new Headers();
  for (const name of settings.relayedHeaders) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (location !== null) headers.set(LOCATION_HEADER, location);
  for (const cookie of upstream.headers.getSetCookie()) {
    headers.append(SET_COOKIE_HEADER, cookie);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function formRequest(
  request: Request,
  target: SentLinkTarget,
  settings: ForwarderSettings,
  webOrigin: string,
): Promise<Request | Response> {
  if (request.method !== FORM_METHOD) {
    return settings.onNotAllowed(request, [
      FORM_METHOD,
      ...settings.probeMethods,
    ]);
  }
  if (!isSameOriginForm(request, webOrigin)) {
    return settings.onRefusedForm(request, FORM_REFUSAL.crossSite);
  }
  if (!isUrlencodedForm(request)) {
    return settings.onRefusedForm(request, FORM_REFUSAL.unsupportedType);
  }
  const form = await readLimited(request, settings.maxFormBytes);
  if (form === null) {
    return settings.onRefusedForm(request, FORM_REFUSAL.tooLarge);
  }
  return formAsGet(request, target.internalUrl, form);
}

function asRequested(
  request: Request,
  target: SentLinkTarget,
  settings: ForwarderSettings,
): Request | Response | Promise<Response> {
  if (!settings.forwardedMethods.includes(request.method)) {
    return settings.onNotAllowed(request, [
      ...settings.forwardedMethods,
      ...settings.probeMethods,
    ]);
  }
  // The port rebuilds the init from this Request; building it with the same
  // helper keeps one rule for bodyless methods and stripped headers.
  return new Request(target.internalUrl, buildForwardRequestInit(request));
}

async function internalRequest(
  request: Request,
  target: SentLinkTarget,
  settings: ForwarderSettings,
  webOrigin: string,
): Promise<Request | Response> {
  if (target.forward === SENT_LINK_FORWARD.formAsQuery) {
    return formRequest(request, target, settings, webOrigin);
  }
  return asRequested(request, target, settings);
}

interface UnmappedCheck {
  readonly table: SentLinkTable;
  readonly origins: readonly string[];
  readonly isInternalPath: InternalPathMatcher;
}

// Classified by the rule the move itself follows (relative, protocol-relative
// included, or on the web or an api origin), on the path it would land on.
function isUnmappedApiRedirect(
  check: UnmappedCheck,
  location: string,
  target: URL,
): boolean {
  if (!movesToWeb(location, target, check.origins)) return false;
  const path = landedPath(target);
  if (!check.isInternalPath(path)) return false;
  return !publishesInternalPath(check.table, path);
}

function refusesUnmapped(
  settings: ForwarderSettings,
  check: UnmappedCheck,
  location: string,
  target: URL,
): boolean {
  if (settings.unmappedRedirects === UNMAPPED_REDIRECT.keep) return false;
  return isUnmappedApiRedirect(check, location, target);
}

async function answered(
  request: Request,
  upstream: Response,
  settings: ForwarderSettings,
  internal: Request,
  context: {
    webOrigin: string;
    moveLocation: MoveLocation;
    check: UnmappedCheck;
  },
): Promise<Response> {
  const location = upstream.headers.get(LOCATION_HEADER);
  if (location === null) return relay(upstream, settings, null);
  const target = parseLocation(location, internal.url);
  if (target === null) return settings.onRefusedRedirect(request, location);
  const unmapped = refusesUnmapped(settings, context.check, location, target);
  if (unmapped && settings.unmappedRedirects === UNMAPPED_REDIRECT.unmatched) {
    return settings.onUnmatched(request);
  }
  if (unmapped) return settings.onRefusedRedirect(request, location);
  const moved = context.moveLocation({
    location,
    webOrigin: context.webOrigin,
    target: internal.url,
  });
  return relay(upstream, settings, moved);
}

async function withCors(
  cors: CorsSettings | null,
  entry: CorsRequest | null,
  response: Response | Promise<Response>,
): Promise<Response> {
  const resolved = await response;
  if (cors === null || entry === null) return resolved;
  return withCorsHeaders(cors, resolved, entry.origin);
}

function answeredPreflight(
  cors: CorsSettings | null,
  entry: CorsRequest | null,
  request: Request,
  methods: readonly string[],
): Response | null {
  if (cors === null || entry === null || entry.origin === null) return null;
  return preflight(cors, request, entry.origin, methods);
}

/**
 * A route handler serving every forwarded path in `links`: it sends
 * `forwardedMethods` to the internal endpoint through `proxy` and relays the
 * status, every Set-Cookie and the Location (per `location`), plus
 * `relayedHeaders`. A `form-as-query` entry takes only a same-origin POSTed
 * form, sent on as a GET with the fields as its query. A path with no entry
 * goes to `onUnmatched` (a 404) and never reaches the api; `probeMethods` go
 * to `onProbe` (a 204) without being forwarded, so a probe cannot spend a
 * one-time link; any other method goes to `onNotAllowed` (a 405). A redirect
 * to an internal path the table does not publish follows
 * `unmappedRedirects`. Entries named in `cors` answer preflights and add
 * `Access-Control-Allow-Origin` for an allowed origin.
 */
export function createSentLinkForwarder<T extends SentLinkTable>(
  links: SentLinks<T>,
  options: SentLinkForwarderOptions,
): (request: Request) => Promise<Response> {
  const settings = resolveForwarderOptions(options);
  const cors = resolveCors(links.table, options.cors);
  const moveLocation = locationMovers(links, settings.apiOrigins)[
    settings.location
  ];
  const check: UnmappedCheck = {
    table: links.table,
    origins: settings.apiOrigins,
    isInternalPath:
      settings.isInternalPath ?? defaultInternalPathMatcher(links.table),
  };

  return async (request) => {
    const requestUrl = settings.requestUrl(request);
    const target = links.targetFor(requestUrl, settings.apiOrigin);
    if (target === null) return settings.onUnmatched(request);
    const entry = corsRequest(cors, request, new URL(requestUrl).pathname);
    const methods = settings.forwardedMethods;
    const allowedPreflight = answeredPreflight(cors, entry, request, methods);
    if (allowedPreflight !== null) return allowedPreflight;
    if (settings.probeMethods.includes(request.method)) {
      return withCors(cors, entry, settings.onProbe(request));
    }
    const webOrigin = settings.webOrigin ?? new URL(requestUrl).origin;
    const internal = await internalRequest(
      request,
      target,
      settings,
      webOrigin,
    );
    if (internal instanceof Response) return withCors(cors, entry, internal);
    const upstream = await settings.proxy.forward(internal);
    const response = answered(request, upstream, settings, internal, {
      webOrigin,
      moveLocation,
      check: { ...check, origins: [webOrigin, ...check.origins] },
    });
    return withCors(cors, entry, response);
  };
}
