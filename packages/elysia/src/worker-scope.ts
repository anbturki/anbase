import { AsyncLocalStorage } from "node:async_hooks";

/** The subset of a Worker's `ExecutionContext` this package relies on. */
export type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
};

export type WorkerScope<
  Env = unknown,
  Ctx extends WorkerExecutionContext = WorkerExecutionContext,
> = {
  env: Env | undefined;
  ctx: Ctx | undefined;
};

export const WORKER_SCOPE_PARTS = ["scope", "env", "ctx"] as const;
export type WorkerScopePart = (typeof WORKER_SCOPE_PARTS)[number];

const MISSING_MESSAGES: Record<WorkerScopePart, string> = {
  scope:
    "No Worker request scope is active: call this inside a request handled by createCloudflareWorkerApp, or inside runInWorkerScope.",
  env: "The Worker request scope has no env: pass it to fetch(request, env, ctx).",
  ctx: "The Worker request scope has no execution context: pass it to fetch(request, env, ctx).",
};

/**
 * A programming error, not an `AppError`: `toErrorBody` answers it with the
 * generic internal body, and `errorPlugin` logs this message and `missing`.
 */
export class WorkerScopeMissingError extends Error {
  readonly missing: WorkerScopePart;

  constructor(missing: WorkerScopePart) {
    super(MISSING_MESSAGES[missing]);
    this.name = "WorkerScopeMissingError";
    this.missing = missing;
  }
}

// Workers forbids randomness, I/O and timers at global scope; constructing the
// storage is none of those.
const storage = new AsyncLocalStorage<
  WorkerScope<unknown, WorkerExecutionContext>
>();

export function runInWorkerScope<T, Env, Ctx extends WorkerExecutionContext>(
  scope: WorkerScope<Env, Ctx>,
  fn: () => T,
): T {
  return storage.run(scope, fn);
}

function activeScope(): WorkerScope<unknown, WorkerExecutionContext> {
  const scope = storage.getStore();
  if (scope === undefined) throw new WorkerScopeMissingError("scope");
  return scope;
}

/**
 * The current request's Worker `env`, typed as the caller's `Env` without a
 * runtime check (as Hono's `Bindings` and `cloudflare:workers`' `env` are).
 * To validate, parse it: `schema.parse(workerEnv<unknown>())`.
 */
export function workerEnv<Env>(): Env {
  const { env } = activeScope();
  if (env === undefined) throw new WorkerScopeMissingError("env");
  return env as Env;
}

/** The current request's execution context, typed as `Ctx` without a runtime check. */
export function workerContext<
  Ctx extends WorkerExecutionContext = WorkerExecutionContext,
>(): Ctx {
  const { ctx } = activeScope();
  if (ctx === undefined) throw new WorkerScopeMissingError("ctx");
  return ctx as Ctx;
}

/** The current request's execution context, or `undefined` outside one. */
export function currentWorkerContext(): WorkerExecutionContext | undefined {
  return storage.getStore()?.ctx;
}

/** Wraps one request inside the Worker scope; call `next` to run the app. */
export type WorkerAround = (
  next: () => Promise<Response>,
  request: Request,
) => Promise<Response>;

/** Nests layers so the first one is outermost. */
export function composeWorkerArounds(
  ...layers: readonly WorkerAround[]
): WorkerAround {
  return (next, request) => {
    let run = next;
    for (const layer of [...layers].reverse()) {
      const inner = run;
      run = () => layer(inner, request);
    }
    return run();
  };
}

/**
 * Wraps any work in the Worker scope, not only a request: a Workflow run or
 * one of its steps. Every `WorkerScopeLayer` is also a `WorkerAround`.
 */
export type WorkerScopeLayer = <T>(next: () => Promise<T>) => Promise<T>;

/** Nests layers so the first one is outermost, like `composeWorkerArounds`. */
export function composeWorkerScopes(
  ...layers: readonly WorkerScopeLayer[]
): WorkerScopeLayer {
  return function scope<T>(next: () => Promise<T>): Promise<T> {
    let run = next;
    for (const layer of [...layers].reverse()) {
      const inner = run;
      run = () => layer(inner);
    }
    return run();
  };
}
