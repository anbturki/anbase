import { AsyncLocalStorage } from "node:async_hooks";
import { forwardingHandler } from "./forwarding-proxy";
import {
  createPostgresDb,
  type PostgresDb,
  type PostgresDbConfig,
} from "./postgres-db";
import type { PostgresNoticeHandler } from "./postgres-notice";

export type RequestScopedPostgresDbOptions<
  TSchema extends Record<string, unknown>,
> = {
  /** Built lazily, once, the first time no request scope is active. */
  fallback?: () => PostgresDbConfig<TSchema>;
  /** The notice handler of every client built here whose config sets neither `onNotice` nor `options.onnotice`. */
  onNotice?: PostgresNoticeHandler;
};

export type RequestScopedPostgresDb<TSchema extends Record<string, unknown>> = {
  db: PostgresDb<TSchema>["db"];
  queryClient: PostgresDb<TSchema>["queryClient"];
  runWithPostgresDb<T>(config: PostgresDbConfig<TSchema>, fn: () => T): T;
};

function dispatchProxy<T extends object>(resolve: () => T, shell: T): T {
  return new Proxy(shell, forwardingHandler(resolve));
}

// A plain function, not an arrow, so the shell has a non-configurable
// `prototype` like postgres.js's `Sql` does; a proxy may not report a
// non-configurable property its target lacks.
function callableShell<T extends object>(): T {
  return function queryClient() {} as unknown as T;
}

/**
 * The Cloudflare Workers counterpart to createLazySingleton: a binding like
 * Hyperdrive's connection string only exists inside fetch(request, env),
 * never at module scope, so the client can't be built once and reused the
 * way Bun's can - it must be built fresh per request and scoped to it.
 * `runWithPostgresDb` does that via AsyncLocalStorage; `db`/`queryClient`
 * are proxies that read whichever client is active for the current request,
 * falling through to a lazy `fallback` (the Bun/Docker path, no request
 * scope involved) when none is.
 */
export function createRequestScopedPostgresDb<
  TSchema extends Record<string, unknown>,
>(
  options?: RequestScopedPostgresDbOptions<TSchema>,
): RequestScopedPostgresDb<TSchema> {
  const requestScope = new AsyncLocalStorage<PostgresDb<TSchema>>();
  let fallbackInstance: PostgresDb<TSchema> | undefined;

  function build(config: PostgresDbConfig<TSchema>): PostgresDb<TSchema> {
    return createPostgresDb({
      ...config,
      onNotice:
        config.onNotice ?? config.options?.onnotice ?? options?.onNotice,
    });
  }

  function fallback(): PostgresDb<TSchema> {
    if (!fallbackInstance) {
      if (!options?.fallback) {
        throw new Error(
          "createRequestScopedPostgresDb: no request-scoped client is active and no fallback was configured.",
        );
      }
      fallbackInstance = build(options.fallback());
    }
    return fallbackInstance;
  }

  function current(): PostgresDb<TSchema> {
    return requestScope.getStore() ?? fallback();
  }

  function runWithPostgresDb<T>(
    config: PostgresDbConfig<TSchema>,
    fn: () => T,
  ): T {
    return requestScope.run(build(config), fn);
  }

  return {
    db: dispatchProxy(() => current().db, {} as PostgresDb<TSchema>["db"]),
    queryClient: dispatchProxy(
      () => current().queryClient,
      callableShell<PostgresDb<TSchema>["queryClient"]>(),
    ),
    runWithPostgresDb,
  };
}
