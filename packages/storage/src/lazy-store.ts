import type { WritableObjectStore } from "./object-store-port";

/**
 * A store that calls `build` once, on its first method call, so a module
 * exporting it can be imported where the real store's settings are missing.
 * A `build` that throws is called again on the next use.
 */
export function createLazyStore(
  build: () => WritableObjectStore,
): WritableObjectStore {
  let instance: WritableObjectStore | undefined;

  function current(): WritableObjectStore {
    instance ??= build();
    return instance;
  }

  return {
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
}
