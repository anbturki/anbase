/** A single value held outside React state, for values that change too often to live in it. */
export type ValueStore<T> = {
  readonly get: () => T;
  /** The value the store was created with: what the server rendered, so hydration matches. */
  readonly getInitial: () => T;
  /** Notifies subscribers only when the store's `equals` check says the value changed. */
  readonly set: (next: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

export type ValueStoreOptions<T> = {
  /** Compares values to decide whether `set()` notifies. Default: `Object.is`. */
  equals?: (a: T, b: T) => boolean;
};

/** A selector result `Object.is` can compare: an object would re-render every subscriber on every change. Pass a custom `isEqual` to `useStoreSelector` to select a non-primitive instead. */
export type StoreSelection =
  | string
  | number
  | boolean
  | bigint
  | symbol
  | undefined
  | null;

export function createValueStore<T>(
  initial: T,
  { equals = Object.is }: ValueStoreOptions<T> = {},
): ValueStore<T> {
  let current = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
    getInitial: () => initial,
    set: (next) => {
      if (equals(next, current)) {
        return;
      }
      current = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
