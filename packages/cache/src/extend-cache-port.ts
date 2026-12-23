import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import type { CachePort } from "./cache-port";
import {
  CACHE_HOOK_POINTS,
  CACHE_OPERATION,
  CACHE_OVERRIDE_POINTS,
  type CacheExtensions,
  type CacheGetOrSetInput,
  type CacheHookContext,
  type CacheHookSignatures,
  type CacheKeyInput,
  type CacheOperation,
  type CacheOverrideSignatures,
  type CacheSetInput,
} from "./extension-points";

const NO_CONTEXT: CacheHookContext = {};

/**
 * `port` with hooks, overrides and plugins around every operation; `close`
 * passes straight through. `getOrSet` runs once as itself, so its stampede
 * guard holds and the `get`/`set` hooks do not fire inside it. With nothing
 * to add, returns `port` itself.
 */
export function extendCachePort(
  port: CachePort,
  extensions: CacheExtensions,
): CachePort {
  const composed = composeExtensions<
    CacheHookSignatures,
    CacheOverrideSignatures
  >(extensions, {
    hooks: CACHE_HOOK_POINTS,
    overrides: CACHE_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  const set: ExtendedOperation<
    CacheOperation,
    CacheSetInput,
    void,
    CacheHookContext
  > = {
    op: CACHE_OPERATION.set,
    before: composed.hooks("beforeSet"),
    after: composed.hooks("afterSet"),
    onError,
    overrides: composed.overrides("set"),
  };
  const has: ExtendedOperation<
    CacheOperation,
    CacheKeyInput,
    boolean,
    CacheHookContext
  > = {
    op: CACHE_OPERATION.has,
    before: composed.hooks("beforeHas"),
    after: composed.hooks("afterHas"),
    onError,
    overrides: composed.overrides("has"),
  };
  const remove: ExtendedOperation<
    CacheOperation,
    CacheKeyInput,
    void,
    CacheHookContext
  > = {
    op: CACHE_OPERATION.delete,
    before: composed.hooks("beforeDelete"),
    after: composed.hooks("afterDelete"),
    onError,
    overrides: composed.overrides("delete"),
  };
  const get = {
    op: CACHE_OPERATION.get,
    before: composed.hooks("beforeGet"),
    after: composed.hooks("afterGet"),
    onError,
    overrides: [],
  } as const;
  const getOrSet = {
    op: CACHE_OPERATION.getOrSet,
    before: composed.hooks("beforeGetOrSet"),
    after: composed.hooks("afterGetOrSet"),
    onError,
    overrides: [],
  } as const;
  const nothingAdded =
    isUnextended(get) &&
    isUnextended(set) &&
    isUnextended(has) &&
    isUnextended(remove) &&
    isUnextended(getOrSet);
  if (nothingAdded) return port;

  return {
    kind: port.kind,
    get<T>(key: string): Promise<T | undefined> {
      const call: ExtendedOperation<
        CacheOperation,
        CacheKeyInput,
        T | undefined,
        CacheHookContext
      > = get;
      return runExtended(call, { key }, NO_CONTEXT, (input) =>
        port.get<T>(input.key),
      );
    },
    set: (key, value, ttlMs) =>
      runExtended(set, { key, value, ttlMs }, NO_CONTEXT, (input) =>
        port.set(input.key, input.value, input.ttlMs),
      ),
    has: (key) =>
      runExtended(has, { key }, NO_CONTEXT, (input) => port.has(input.key)),
    delete: (key) =>
      runExtended(remove, { key }, NO_CONTEXT, (input) =>
        port.delete(input.key),
      ),
    getOrSet<T>(
      key: string,
      ttlMs: number | undefined,
      produce: () => Promise<T>,
    ): Promise<T> {
      const call: ExtendedOperation<
        CacheOperation,
        CacheGetOrSetInput,
        T,
        CacheHookContext
      > = getOrSet;
      return runExtended(call, { key, ttlMs }, NO_CONTEXT, (input) =>
        port.getOrSet(input.key, input.ttlMs, produce),
      );
    },
    close: () => port.close(),
  };
}
