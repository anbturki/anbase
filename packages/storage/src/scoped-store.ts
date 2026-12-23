import { AsyncLocalStorage } from "node:async_hooks";
import { createLazyStore } from "./lazy-store";
import type { WritableObjectStore } from "./object-store-port";

export type RequestScopedStoreOptions = {
  /** Built lazily, once, the first time no request scope is active. */
  fallback?: () => WritableObjectStore;
};

export type RequestScopedStore = {
  /** Reads whichever store is active for the current request, else the fallback. */
  store: WritableObjectStore;
  runWithStore<T>(store: WritableObjectStore, fn: () => T): T;
};

function lazyFallback(
  options: RequestScopedStoreOptions | undefined,
): WritableObjectStore | undefined {
  if (!options?.fallback) return undefined;
  return createLazyStore(options.fallback);
}

/**
 * A store per request: a Cloudflare binding such as R2 only exists inside
 * fetch(request, env), so `runWithStore` scopes one to the request through
 * AsyncLocalStorage and `store` dispatches to it, falling through to the
 * lazy `fallback` (the Bun path) outside any request.
 */
export function createRequestScopedStore(
  options?: RequestScopedStoreOptions,
): RequestScopedStore {
  const requestScope = new AsyncLocalStorage<WritableObjectStore>();
  const fallback = lazyFallback(options);

  function current(): WritableObjectStore {
    const scoped = requestScope.getStore();
    if (scoped) return scoped;
    if (!fallback) {
      throw new Error(
        "createRequestScopedStore: no request-scoped store is active and no fallback was configured.",
      );
    }
    return fallback;
  }

  const store: WritableObjectStore = {
    get kind() {
      return current().kind;
    },
    async fetch(key, range) {
      return current().fetch(key, range);
    },
    async put(key, bytes, contentType) {
      return current().put(key, bytes, contentType);
    },
    async remove(key) {
      return current().remove(key);
    },
    async presignGet(key, expiresInSeconds) {
      return current().presignGet(key, expiresInSeconds);
    },
  };

  function runWithStore<T>(scoped: WritableObjectStore, fn: () => T): T {
    return requestScope.run(scoped, fn);
  }

  return { store, runWithStore };
}
