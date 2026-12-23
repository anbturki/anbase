/**
 * Every adapter this package ships; `drizzle-postgres` is imported from
 * `@anbase/rate-limit/drizzle-postgres`.
 */
export const RATE_LIMIT_ADAPTERS = [
  "memory",
  "drizzle-postgres",
  "durable-object",
] as const;
export type RateLimitAdapter = (typeof RATE_LIMIT_ADAPTERS)[number];

export type AdmitResult =
  | { allowed: true }
  | { allowed: false; retryAfterMs: number };

// Async so a shared store can back it - Cloudflare Workers keeps no memory
// across isolates, and every Workers primitive (Durable Object RPC, the Rate
// Limiting binding) is async.
export interface RateLimiterPort {
  /** Ties the port back to `RATE_LIMIT_ADAPTERS`: an adapter not listed there fails `tsc`. */
  readonly kind: RateLimitAdapter;
  admit(key: string): Promise<AdmitResult>;
  reset(key: string): Promise<void>;
}
