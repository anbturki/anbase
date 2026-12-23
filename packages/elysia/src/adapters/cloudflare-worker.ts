import { type AnyElysia, Elysia } from "elysia";
import { CloudflareAdapter } from "elysia/adapter/cloudflare-worker";
import {
  runInWorkerScope,
  type WorkerAround,
  type WorkerExecutionContext,
} from "../worker-scope";

export type CloudflareWorkerOptions = {
  /** Runs inside the request's Worker scope, around the app: a per-request db, say. */
  around?: WorkerAround;
};

export type CloudflareWorkerFetch = (
  request: Request,
  env?: unknown,
  ctx?: WorkerExecutionContext,
) => Promise<Response>;

export type CloudflareWorkerApp<App extends AnyElysia> = {
  app: App;
  fetch: CloudflareWorkerFetch;
};

const passThrough: WorkerAround = (next) => next();

/**
 * The adapter can only be set at `new Elysia({ adapter })` construction, not
 * retrofitted onto an already-built instance - `build` runs against a
 * Cloudflare-adapted instance from the start.
 *
 * Built eagerly, at module scope, not deferred to the first request -
 * Cloudflare Workers imposes two restrictions that point in OPPOSITE
 * directions for this call:
 *   - Module ("global") scope forbids generating randomness, I/O, and
 *     timers. This is why `seedOf` (used by `errorPlugin`/`accessLogPlugin`)
 *     is a monotonic counter, not `crypto.randomUUID()` - a counter is
 *     plain synchronous code, safe at module scope.
 *   - Request-handling scope forbids `eval`/`new Function` - Elysia's own
 *     `.compile()` step generates its optimized handlers this way
 *     internally, so calling `.compile()` lazily inside a request handler
 *     throws "Code generation from strings disallowed for this context"
 *     (confirmed empirically - a lazy `app ??= build().compile()` inside
 *     `fetch` fails on any app with a custom `.onError()`, which is exactly
 *     what `errorPlugin` registers). `eval`/`new Function` ARE allowed at
 *     module scope during a Worker's startup phase (Workers compatibility
 *     date >= 2025-06-01), which is why building here instead works.
 * Building eagerly at module scope satisfies both: no randomness at this
 * scope (seedOf's counter), and compile-time codegen is allowed here.
 *
 * Elysia's `handle` takes only the request, so `env`/`ctx` reach routes
 * through one AsyncLocalStorage scope per request (`workerEnv`/`workerContext`).
 */
export function createCloudflareWorkerApp<App extends AnyElysia>(
  build: (app: Elysia) => App,
  options: CloudflareWorkerOptions = {},
): CloudflareWorkerApp<App> {
  const app = build(new Elysia({ adapter: CloudflareAdapter })).compile();
  const around = options.around ?? passThrough;
  const fetch: CloudflareWorkerFetch = (request, env, ctx) =>
    runInWorkerScope({ env, ctx }, () =>
      around(() => app.handle(request), request),
    );
  return { app, fetch };
}
