const wrappersByOwner = new WeakMap<object, WeakMap<object, unknown>>();

function isFixedValue(target: object, property: PropertyKey): boolean {
  const descriptor = Reflect.getOwnPropertyDescriptor(target, property);
  return descriptor?.configurable === false && descriptor.writable === false;
}

function readWrappedProperty(real: object, property: PropertyKey): unknown {
  const value = Reflect.get(real, property, real);
  // A proxy must report a frozen property's exact value, or the engine throws.
  if (isFixedValue(real, property)) {
    return value;
  }
  return bindToOwner(value, real);
}

/**
 * Like `value.bind(owner)` for a function, but through a proxy, because a
 * bound function drops the original's own properties: a callable object such
 * as a postgres.js `Sql` client came back without `.options` or `.end`.
 * Calls run with `owner` as `this`; properties and `new` reach the original;
 * the same function and owner always return the same wrapper.
 */
export function bindToOwner(value: unknown, owner: object): unknown {
  if (typeof value !== "function") {
    return value;
  }
  let wrappers = wrappersByOwner.get(owner);
  if (!wrappers) {
    wrappers = new WeakMap();
    wrappersByOwner.set(owner, wrappers);
  }
  const cached = wrappers.get(value);
  if (cached) {
    return cached;
  }
  const wrapper = new Proxy(value, {
    apply: (target, _thisArg, args) => Reflect.apply(target, owner, args),
    get: (target, property) => readWrappedProperty(target, property),
  });
  wrappers.set(value, wrapper);
  return wrapper;
}

/** Proxy traps that read every property, check and call from `resolve()`. */
export function forwardingHandler<T extends object>(
  resolve: () => T,
): ProxyHandler<T> {
  return {
    get(_target, property) {
      const real = resolve();
      return bindToOwner(Reflect.get(real, property, real), real);
    },
    apply(_target, thisArg, args) {
      const real = resolve();
      if (typeof real !== "function") {
        throw new TypeError("The proxied value is not callable.");
      }
      return Reflect.apply(real, thisArg, args);
    },
    has(_target, property) {
      return Reflect.has(resolve(), property);
    },
    ownKeys(_target) {
      return Reflect.ownKeys(resolve());
    },
    getOwnPropertyDescriptor(_target, property) {
      return Reflect.getOwnPropertyDescriptor(resolve(), property);
    },
  };
}
