import {
  asIdempotencyRecord,
  type EmailIdempotencyRecord,
  type EmailIdempotencyStore,
} from "./idempotency-store";

/** The part of a key-value cache this store uses; `@anbase/cache`'s `CachePort` fits it. */
export interface IdempotencyCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * Records in a shared cache, so every process and Worker sees them. The
 * claim reads then writes, which a cache interface cannot make atomic: it
 * stops sequential retries (the job that runs again later), not two sends
 * with one key racing each other. Those need a store whose `claim` is one
 * atomic write (Redis `SET NX PX`, `INSERT ... ON CONFLICT DO NOTHING`).
 */
export function cacheEmailIdempotencyStore(
  cache: IdempotencyCache,
): EmailIdempotencyStore {
  return {
    async claim(key, record, ttlMs) {
      const existing = asIdempotencyRecord(await cache.get<unknown>(key));
      if (existing) return existing;
      await cache.set<EmailIdempotencyRecord>(key, record, ttlMs);
      return undefined;
    },
    async put(key, record, ttlMs) {
      await cache.set<EmailIdempotencyRecord>(key, record, ttlMs);
    },
    async release(key) {
      await cache.delete(key);
    },
  };
}
