export type RequestContext = {
  requestId: string;
  startedAt: number;
};

const tracked = new WeakMap<Request, RequestContext>();

/**
 * Idempotent: the first plugin to see a request (request-id or access-log,
 * whichever is mounted) creates the entry; every later reader gets the same
 * one. Keyed off the `Request` object itself, not `derive`, because `derive`
 * does not run for a route that fails to match - and a 404 still needs a
 * request id on its response and a line in the access log.
 */
export function trackRequest(
  request: Request,
  requestId: string,
): RequestContext {
  const existing = tracked.get(request);
  if (existing) return existing;
  const context: RequestContext = { requestId, startedAt: performance.now() };
  tracked.set(request, context);
  return context;
}

export function contextOf(request: Request): RequestContext | undefined {
  return tracked.get(request);
}
