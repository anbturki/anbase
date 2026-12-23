/** Every adapter this package ships. */
export const CACHE_ADAPTERS = ["memory", "redis"] as const;
export type CacheAdapter = (typeof CACHE_ADAPTERS)[number];

export interface CachePort {
  /** Ties the port back to `CACHE_ADAPTERS`: an adapter not listed there fails `tsc`. */
  readonly kind: CacheAdapter;
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  has(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  /**
   * Concurrent calls for the same key while nothing is cached collapse into
   * one call to `produce`, guarding against a cache-stampede on a cold key.
   */
  getOrSet<T>(
    key: string,
    ttlMs: number | undefined,
    produce: () => Promise<T>,
  ): Promise<T>;
  close(): Promise<void>;
}
