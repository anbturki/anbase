import { forwardingHandler } from "./forwarding-proxy";

/**
 * Defers `factory()` until the first property access on the returned proxy,
 * then caches and reuses that instance. Lets a module export a ready-looking
 * singleton without the act of importing it opening a connection or reading
 * config - only touching the object does.
 */
export function createLazySingleton<T extends object>(factory: () => T): T {
  let instance: T | undefined;

  function resolve(): T {
    if (!instance) {
      instance = factory();
    }
    return instance;
  }

  return new Proxy({} as T, {
    ...forwardingHandler(resolve),
    set(_target, property, value) {
      return Reflect.set(resolve(), property, value);
    },
  });
}
