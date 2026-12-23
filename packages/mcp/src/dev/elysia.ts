import { REQUEST_ID_HEADER } from "@anbase/logger";
import { type AnyElysia, StatusMap, type TraceHandler } from "elysia";
import type { McpEndpoint } from "../endpoint/endpoint";
import { refusalResponse } from "../endpoint/responses";
import { DEV_MCP_ENDPOINT_DEFAULTS } from "./defaults";
import type {
  DevRecordedError,
  DevRequestSource,
  DevRouteSource,
  DevSpan,
} from "./ports";
import {
  createRequestRecorder,
  type RequestRecorder,
} from "./request-recorder";

/** The lifecycle steps a recorded request is timed by, as Elysia's trace names them. */
export const TRACED_EVENTS = [
  "request",
  "parse",
  "transform",
  "beforeHandle",
  "handle",
  "afterHandle",
  "mapResponse",
] as const;
type TracedEvent = (typeof TRACED_EVENTS)[number];

const TRACE_LISTENERS = {
  request: "onRequest",
  parse: "onParse",
  transform: "onTransform",
  beforeHandle: "onBeforeHandle",
  handle: "onHandle",
  afterHandle: "onAfterHandle",
  mapResponse: "onMapResponse",
} as const satisfies { readonly [K in TracedEvent]: `on${Capitalize<K>}` };
type Listeners = Pick<
  Parameters<TraceHandler>[0],
  (typeof TRACE_LISTENERS)[TracedEvent]
>;

export const DEV_MCP_REMOTE_REFUSED_CODE = "DEV_MCP_REMOTE_REFUSED";
const FORBIDDEN_STATUS = 403;
const IPV6_LOOPBACK = "::1";
const IPV4_LOOPBACK = /^(?:::ffff:)?127(?:\.\d{1,3}){3}$/;
const UNKNOWN_STATUS = 0;
const DURATION_DECIMALS = 2;

/** True for an IPv4 loopback (127.0.0.0/8), `::1`, or an IPv4-mapped loopback. */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined) return false;
  return address === IPV6_LOOPBACK || IPV4_LOOPBACK.test(address);
}

/**
 * Headers a reverse proxy or tunnel adds. A proxy on this machine connects
 * from loopback for a client anywhere, so a request carrying one is not
 * taken to come from this machine.
 */
export const DEV_PROXY_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-real-ip",
  "cf-connecting-ip",
] as const;

/** The default `allowClient`: a loopback address, and no header a proxy in front would add. */
export function isLocalClient(
  address: string | undefined,
  request: Request,
): boolean {
  if (!isLoopbackAddress(address)) return false;
  return !DEV_PROXY_HEADERS.some((header) => request.headers.has(header));
}

/** The default `onRefused`: 403 with `DEV_MCP_REMOTE_REFUSED`. */
export function refuseRemoteClient(): Response {
  return refusalResponse({
    status: FORBIDDEN_STATUS,
    code: DEV_MCP_REMOTE_REFUSED_CODE,
    message: "The dev MCP endpoint answers only clients on this machine.",
  });
}

export interface DevMcpElysiaOptions {
  /** Where the endpoint answers, every method. Default: `DEV_MCP_ENDPOINT_DEFAULTS.path`. */
  path?: string;
  /** Where requests are recorded. Default: a `createRequestRecorder()` of its own. */
  recorder?: RequestRecorder;
  /**
   * Whether the client (its address from Bun's `server.requestIP`, undefined
   * where there is none, and the request) may call the endpoint. Default:
   * `isLocalClient`, so a server listening on every interface, or behind a
   * proxy on this machine, still answers only this machine.
   */
  allowClient?: (address: string | undefined, request: Request) => boolean;
  /** The answer to a client `allowClient` refuses. Default: `refuseRemoteClient` (403 `DEV_MCP_REMOTE_REFUSED`). */
  onRefused?: (
    request: Request,
    address: string | undefined,
  ) => Response | Promise<Response>;
  /** Whether a request to this path is recorded. Default: every path but the endpoint's own. */
  recordPath?: (path: string) => boolean;
}

export interface DevMcpElysia {
  /** Recent requests and the errors they threw, for `devTools`' `requests`. */
  readonly requests: DevRequestSource;
  /** The routes of the app the plugin is mounted on, read when asked, for `devTools`' `routes`. */
  readonly routes: DevRouteSource;
  /**
   * The Elysia plugin: records every request on the app it is mounted on
   * (global trace and after-response hooks), and answers MCP at `path`.
   */
  plugin(endpoint: McpEndpoint): <App extends AnyElysia>(app: App) => App;
}

interface Pending {
  startedAt: Date;
  started: number;
  spans: DevSpan[];
  error?: DevRecordedError;
}

type Status = number | keyof typeof StatusMap;

function numericStatus(status: Status | undefined, response: unknown): number {
  if (response instanceof Response) return response.status;
  if (typeof status === "number") return status;
  if (status === undefined) return UNKNOWN_STATUS;
  return StatusMap[status] ?? UNKNOWN_STATUS;
}

function rounded(ms: number): number {
  return Number(ms.toFixed(DURATION_DECIMALS));
}

function requestIdOf(headers: Record<string, unknown>): string | undefined {
  const id = headers[REQUEST_ID_HEADER];
  return typeof id === "string" ? id : undefined;
}

/**
 * A dev MCP endpoint on an Elysia app, with what it reads from the app:
 * its recent requests (with errors and lifecycle timings, from Elysia's own
 * trace) and its routes. Mount `plugin(endpoint)` only where the dev gate is
 * open; it adds a trace to every request.
 */
export function createDevMcpElysia(
  options: DevMcpElysiaOptions = {},
): DevMcpElysia {
  const path = options.path ?? DEV_MCP_ENDPOINT_DEFAULTS.path;
  const recorder = options.recorder ?? createRequestRecorder();
  const allowClient = options.allowClient ?? isLocalClient;
  const onRefused = options.onRefused ?? refuseRemoteClient;
  const recordPath = options.recordPath ?? ((requested) => requested !== path);
  const pending = new WeakMap<Request, Pending>();
  let mountedOn: AnyElysia | undefined;

  const routes: DevRouteSource = {
    routes: () =>
      (mountedOn?.routes ?? []).map((route) => ({
        method: route.method,
        path: route.path,
      })),
  };

  // A served request (Bun.serve) calls the trace once per phase, each call's
  // listeners firing only for its own steps, so every call adds to one entry.
  function entryFor(request: Request): Pending {
    const known = pending.get(request);
    if (known !== undefined) return known;
    const entry: Pending = {
      startedAt: new Date(),
      started: performance.now(),
      spans: [],
    };
    pending.set(request, entry);
    return entry;
  }

  function trackSpans(request: Request, lifecycle: Listeners): void {
    if (!recordPath(new URL(request.url).pathname)) return;
    const entry = entryFor(request);
    for (const event of TRACED_EVENTS) {
      lifecycle[TRACE_LISTENERS[event]]((step) =>
        step.onStop(({ elapsed, error }) => {
          entry.spans.push({
            event,
            durationMs: rounded(elapsed),
            error: error?.message,
          });
          if (error !== null && entry.error === undefined) {
            entry.error = recorder.describeError(error, event);
          }
        }),
      );
    }
  }

  return {
    requests: recorder,
    routes,
    plugin(endpoint) {
      return (app) => {
        mountedOn = app;
        app
          .trace({ as: "global" }, (lifecycle) =>
            trackSpans(lifecycle.context.request, lifecycle),
          )
          .onAfterResponse(
            { as: "global" },
            ({ request, set, route, responseValue }) => {
              const entry = pending.get(request);
              if (entry === undefined) return;
              pending.delete(request);
              const url = new URL(request.url);
              recorder.record({
                requestId: requestIdOf(set.headers),
                method: request.method,
                path: url.pathname,
                route: route || undefined,
                status: numericStatus(set.status, responseValue),
                startedAt: entry.startedAt.toISOString(),
                durationMs: rounded(performance.now() - entry.started),
                spans: [...entry.spans],
                error: entry.error,
              });
            },
          )
          .all(
            path,
            ({ request, server }) => {
              const address = server?.requestIP(request)?.address;
              if (allowClient(address, request)) return endpoint.fetch(request);
              return onRefused(request, address);
            },
            { parse: "none", detail: { hide: true } },
          );
        return app;
      };
    },
  };
}
