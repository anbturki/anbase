const seeds = new WeakMap<object, string>();
let nextSeed = 0;

/**
 * Elysia deduplicates plugins by `name` (+ `seed`). A factory plugin with a
 * constant name and a varying argument - errorPlugin(logger),
 * accessLogPlugin(logger) - would otherwise collapse to whichever instance
 * was mounted first, silently ignoring the second. Seeding by the argument's
 * identity keeps the dedup where it is wanted (the same logger used twice in
 * one tree is one plugin) and drops it where it is not.
 *
 * A monotonic counter, not `crypto.randomUUID()`: this must be callable at
 * Cloudflare Workers' module-evaluation ("global") scope, where the runtime
 * forbids generating random values but allows plain synchronous code. Only
 * per-object uniqueness is required here, never unpredictability - a counter
 * satisfies that with no randomness at all.
 */
export function seedOf(dependency: object): string {
  const existing = seeds.get(dependency);
  if (existing) return existing;
  const seed = String(nextSeed++);
  seeds.set(dependency, seed);
  return seed;
}
