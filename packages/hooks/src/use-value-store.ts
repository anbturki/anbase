"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import type { StoreSelection, ValueStore } from "./value-store";

function useStoreSubscribe<T>(store: ValueStore<T>) {
  return useCallback(
    (onStoreChange: () => void) => store.subscribe(onStoreChange),
    [store],
  );
}

/** The store's current value; the component re-renders on every change. */
export function useStoreValue<T>(store: ValueStore<T>): T {
  const subscribe = useStoreSubscribe(store);
  const getSnapshot = useCallback(() => store.get(), [store]);
  // The initial value, not get(): a subtree hydrated after the store moved
  // would otherwise render a value the server never sent.
  const getServerSnapshot = useCallback(() => store.getInitial(), [store]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * `select(value)`; the component re-renders only when that result changes.
 *
 * `select` may be an inline function: React reads the latest snapshot getter
 * on every render, and only a new `subscribe` makes it resubscribe, which
 * depends on the store alone.
 *
 * Without `isEqual`, `select` must return a `StoreSelection` so `Object.is`
 * is a safe default comparison. Pass `isEqual` to select anything else (for
 * example a stable object reference) with a comparison that fits it.
 */
export function useStoreSelector<T, S extends StoreSelection>(
  store: ValueStore<T>,
  select: (value: T) => S,
): S;
export function useStoreSelector<T, S>(
  store: ValueStore<T>,
  select: (value: T) => S,
  isEqual: (a: S, b: S) => boolean,
): S;
export function useStoreSelector<T, S>(
  store: ValueStore<T>,
  select: (value: T) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): S {
  const subscribe = useStoreSubscribe(store);
  // Caches the last selection so a reference-unstable but value-equal result
  // (per isEqual) returns the same reference, the way
  // useSyncExternalStoreWithSelector's own cache does.
  const cached = useRef<{ value: S } | undefined>(undefined);
  const resolve = useCallback(
    (next: S): S => {
      if (cached.current !== undefined && isEqual(cached.current.value, next)) {
        return cached.current.value;
      }
      cached.current = { value: next };
      return next;
    },
    [isEqual],
  );
  const getSnapshot = useCallback(
    () => resolve(select(store.get())),
    [store, select, resolve],
  );
  const getServerSnapshot = useCallback(
    () => resolve(select(store.getInitial())),
    [store, select, resolve],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
