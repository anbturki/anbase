import { requirePositiveInteger } from "../config-checks";
import type {
  EmailIdempotencyRecord,
  EmailIdempotencyStore,
} from "./idempotency-store";

export const MEMORY_IDEMPOTENCY_STORE_DEFAULTS = {
  maxEntries: 10_000,
} as const;

export interface MemoryIdempotencyStoreOptions {
  /** Oldest keys are dropped beyond this many (default: `MEMORY_IDEMPOTENCY_STORE_DEFAULTS.maxEntries`). */
  maxEntries?: number;
  /** The clock expiries are measured on (default: `Date.now`). */
  now?: () => number;
}

interface Entry {
  record: EmailIdempotencyRecord;
  expiresAt: number;
}

/**
 * One process's records: atomic within it, so right for tests, a single
 * long-lived server, or as the model for a shared store. Two processes or
 * Worker isolates do not see each other's keys.
 */
export function memoryEmailIdempotencyStore(
  options: MemoryIdempotencyStoreOptions = {},
): EmailIdempotencyStore {
  const maxEntries = requirePositiveInteger(
    "memoryEmailIdempotencyStore",
    "maxEntries",
    options.maxEntries ?? MEMORY_IDEMPOTENCY_STORE_DEFAULTS.maxEntries,
    "entries",
  );
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry>();

  function live(key: string): EmailIdempotencyRecord | undefined {
    const entry = entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt > now()) return entry.record;
    entries.delete(key);
    return undefined;
  }

  function store(key: string, record: EmailIdempotencyRecord, ttlMs: number) {
    entries.delete(key);
    entries.set(key, { record, expiresAt: now() + ttlMs });
    for (const oldest of entries.keys()) {
      if (entries.size <= maxEntries) break;
      entries.delete(oldest);
    }
  }

  return {
    async claim(key, record, ttlMs) {
      const existing = live(key);
      if (existing) return existing;
      store(key, record, ttlMs);
      return undefined;
    },
    async put(key, record, ttlMs) {
      store(key, record, ttlMs);
    },
    async release(key) {
      entries.delete(key);
    },
  };
}
