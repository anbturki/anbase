import type { CachePort } from "../cache-port";

export type MemoryCacheOptions = {
  defaultTtlMs?: number;
  /** LRU-eviction cap; unbounded when omitted. */
  maxEntries?: number;
};

type Entry = {
  value: unknown;
  expiresAt: number | undefined;
};

export function memoryCache(options?: MemoryCacheOptions): CachePort {
  const store = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<unknown>>();
  const maxEntries = options?.maxEntries;

  function resolveExpiresAt(ttlMs: number | undefined): number | undefined {
    const effectiveTtlMs = ttlMs ?? options?.defaultTtlMs;
    return effectiveTtlMs === undefined
      ? undefined
      : Date.now() + effectiveTtlMs;
  }

  /** Re-inserting moves a Map key to the end, which is what makes eviction LRU rather than FIFO. */
  function touch(key: string, entry: Entry): void {
    store.delete(key);
    store.set(key, entry);
  }

  function evictOldestIfAtCapacity(key: string): void {
    const newKeyWouldExceedCapacity =
      maxEntries !== undefined && !store.has(key) && store.size >= maxEntries;
    if (!newKeyWouldExceedCapacity) return;

    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }

  function readLive(key: string): Entry | undefined {
    const entry = store.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      store.delete(key);
      return undefined;
    }
    touch(key, entry);
    return entry;
  }

  async function get<T>(key: string): Promise<T | undefined> {
    return readLive(key)?.value as T | undefined;
  }

  async function set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    evictOldestIfAtCapacity(key);
    touch(key, { value, expiresAt: resolveExpiresAt(ttlMs) });
  }

  async function has(key: string): Promise<boolean> {
    return readLive(key) !== undefined;
  }

  async function del(key: string): Promise<void> {
    store.delete(key);
  }

  async function getOrSet<T>(
    key: string,
    ttlMs: number | undefined,
    produce: () => Promise<T>,
  ): Promise<T> {
    const cached = readLive(key);
    if (cached !== undefined) {
      return cached.value as T;
    }

    const pending = inFlight.get(key);
    if (pending !== undefined) {
      return pending as Promise<T>;
    }

    const production = produce()
      .then(async (value) => {
        await set(key, value, ttlMs);
        return value;
      })
      .finally(() => {
        inFlight.delete(key);
      });

    inFlight.set(key, production);
    return production;
  }

  async function close(): Promise<void> {
    store.clear();
    inFlight.clear();
  }

  return { kind: "memory", get, set, has, delete: del, getOrSet, close };
}
