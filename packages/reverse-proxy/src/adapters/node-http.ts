import {
  type ClientRequest,
  request as httpRequest,
  type IncomingMessage,
  type RequestOptions,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  buildForwardRequestInit,
  type ForwardRequestInit,
  resolveForwardUrl,
} from "../build-forward-request-init";
import type {
  ReverseProxyOptions,
  ReverseProxyPort,
} from "../reverse-proxy-port";
import { stripResponseHopByHopHeaders } from "../strip-hop-by-hop-headers";

export interface NodeHttpReverseProxyOptions extends ReverseProxyOptions {
  /** Gives up when the backend has not started answering after this many milliseconds; a body already streaming is not cut off. */
  timeoutMs?: number;
}

export const NODE_HTTP_REVERSE_PROXY_DEFAULTS = {
  timeoutMs: 30_000,
} as const satisfies Required<Pick<NodeHttpReverseProxyOptions, "timeoutMs">>;

const HTTPS_PROTOCOL = "https:";

// Fetch's null body statuses (fetch.spec.whatwg.org/#null-body-status): a
// Response with one of them must not be given a body.
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([
  101, 103, 204, 205, 304,
]);

const BODYLESS_RESPONSE_METHOD = "HEAD";

function responseHeaders(message: IncomingMessage): Headers {
  const headers = new Headers();
  const raw = message.rawHeaders;
  for (let index = 0; index + 1 < raw.length; index += 2) {
    headers.append(raw[index] ?? "", raw[index + 1] ?? "");
  }
  return headers;
}

function responseBody(
  message: IncomingMessage,
  method: string,
): ReadableStream<Uint8Array> | null {
  const status = message.statusCode ?? 0;
  if (NULL_BODY_STATUSES.has(status) || method === BODYLESS_RESPONSE_METHOD) {
    message.resume();
    return null;
  }
  return pulledFrom(message);
}

// Pulled one chunk at a time, so a slow reader slows the backend (backpressure).
function pulledFrom(message: IncomingMessage): ReadableStream<Uint8Array> {
  const chunks: AsyncIterator<Buffer> = message[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value));
    },
    cancel() {
      message.destroy();
    },
  });
}

// Throws on what a Response cannot hold (a status below 200, a header value
// outside Latin-1); the caller turns that into a rejection.
function toResponse(message: IncomingMessage, method: string): Response {
  return new Response(responseBody(message, method), {
    status: message.statusCode,
    statusText: message.statusMessage,
    headers: responseHeaders(message),
  });
}

function requestOptions(
  init: ForwardRequestInit,
  signal: AbortSignal,
): RequestOptions {
  return {
    method: init.method,
    headers: Object.fromEntries(new Headers(init.headers).entries()),
    signal,
  };
}

async function* chunksOf(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

function writeBody(
  outgoing: ClientRequest,
  body: RequestInit["body"],
  reject: (reason: unknown) => void,
): void {
  if (!(body instanceof ReadableStream)) {
    outgoing.end();
    return;
  }
  pipeline(Readable.from(chunksOf(body)), outgoing).catch(reject);
}

interface Deadline {
  readonly signal: AbortSignal;
  /** The backend answered: from here only the inbound request's signal can abort. */
  readonly answered: () => void;
}

// A time-to-first-response limit: it must not cut off a body the backend is
// still streaming, so it is cleared as soon as the response starts.
function firstResponseDeadline(
  inbound: AbortSignal,
  timeoutMs: number,
): Deadline {
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort(
      new Error(`The backend did not answer within ${timeoutMs} ms.`),
    );
  }, timeoutMs);
  return {
    signal: AbortSignal.any([inbound, timeout.signal]),
    answered: () => clearTimeout(timer),
  };
}

function send(
  url: string,
  init: ForwardRequestInit,
  deadline: Deadline,
): Promise<Response> {
  const target = new URL(url);
  const open = target.protocol === HTTPS_PROTOCOL ? httpsRequest : httpRequest;
  const method = init.method ?? "GET";
  return new Promise((resolve, reject) => {
    const fail = (reason: unknown) => {
      deadline.answered();
      reject(reason);
    };
    const options = requestOptions(init, deadline.signal);
    const outgoing = open(target, options, (message) => {
      deadline.answered();
      try {
        resolve(toResponse(message, method));
      } catch (error) {
        message.destroy();
        reject(error);
      }
    });
    outgoing.on("error", fail);
    outgoing.on("close", () => {
      fail(new Error(`The backend closed ${url} before it answered.`));
    });
    writeBody(outgoing, init.body, fail);
  });
}

/**
 * Forwards over `node:http`/`node:https`, which send the request's headers as
 * given. Node's global `fetch` (undici) overwrites `sec-fetch-mode` with its
 * own `cors` (`appendFetchMetadata` in lib/web/fetch/util.js), so a browser
 * navigation forwarded through it reads as a script call to the backend.
 * Redirects are never followed: there is no `"follow"` mode.
 */
export function createNodeHttpReverseProxy(
  target: string | URL,
  options?: NodeHttpReverseProxyOptions,
): ReverseProxyPort {
  if (options?.redirectMode === "follow") {
    throw new Error(
      'createNodeHttpReverseProxy never follows redirects; use createFetchReverseProxy for redirectMode "follow".',
    );
  }
  const timeoutMs =
    options?.timeoutMs ?? NODE_HTTP_REVERSE_PROXY_DEFAULTS.timeoutMs;
  return {
    kind: "node-http",
    async forward(request) {
      const url = resolveForwardUrl(request, target, options?.resolveUrl);
      const init = buildForwardRequestInit(request, options);
      const deadline = firstResponseDeadline(request.signal, timeoutMs);
      const response = await send(url, init, deadline);
      return stripResponseHopByHopHeaders(
        response,
        options?.additionalStrippedHeaders,
      );
    },
  };
}
