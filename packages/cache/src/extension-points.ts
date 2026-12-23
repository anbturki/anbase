import {
  type AfterHook,
  type BeforeHook,
  defineExtensionPoints,
  type ErrorHook,
  type ExtensionPlugin,
  type Extensions,
  type HooksOf,
  hookPoints,
  type Override,
  type OverridesOf,
  overridePoints,
} from "@anbase/extend";

export const CACHE_OPERATIONS = [
  "get",
  "set",
  "has",
  "delete",
  "getOrSet",
] as const;
export type CacheOperation = (typeof CACHE_OPERATIONS)[number];
export const CACHE_OPERATION = {
  get: "get",
  set: "set",
  has: "has",
  delete: "delete",
  getOrSet: "getOrSet",
} as const satisfies Record<CacheOperation, CacheOperation>;

/** A `get`, `has` or `delete` call. */
export interface CacheKeyInput {
  readonly key: string;
}

/** A `set(key, value, ttlMs)` call. */
export interface CacheSetInput {
  readonly key: string;
  readonly value: unknown;
  readonly ttlMs?: number;
}

/** A `getOrSet(key, ttlMs, produce)` call; `produce` is not part of it. */
export interface CacheGetOrSetInput {
  readonly key: string;
  readonly ttlMs?: number;
}

/** Hooks see the call and its outcome only: no connection settings reach them. */
export type CacheHookContext = Readonly<Record<never, never>>;

/**
 * `get` and `getOrSet` return the caller's own type, so their after hooks see
 * the value as `unknown` and they have no override point.
 */
export interface CacheHookSignatures {
  beforeGet: BeforeHook<CacheKeyInput, CacheHookContext>;
  afterGet: AfterHook<CacheKeyInput, unknown, CacheHookContext>;
  beforeSet: BeforeHook<CacheSetInput, CacheHookContext>;
  afterSet: AfterHook<CacheSetInput, void, CacheHookContext>;
  beforeHas: BeforeHook<CacheKeyInput, CacheHookContext>;
  afterHas: AfterHook<CacheKeyInput, boolean, CacheHookContext>;
  beforeDelete: BeforeHook<CacheKeyInput, CacheHookContext>;
  afterDelete: AfterHook<CacheKeyInput, void, CacheHookContext>;
  beforeGetOrSet: BeforeHook<CacheGetOrSetInput, CacheHookContext>;
  afterGetOrSet: AfterHook<CacheGetOrSetInput, unknown, CacheHookContext>;
  onError: ErrorHook<CacheOperation, CacheHookContext>;
}

export interface CacheOverrideSignatures {
  set: Override<CacheSetInput, void>;
  has: Override<CacheKeyInput, boolean>;
  delete: Override<CacheKeyInput, void>;
}

export const CACHE_HOOK_POINTS = hookPoints<CacheHookSignatures>()([
  "beforeGet",
  "afterGet",
  "beforeSet",
  "afterSet",
  "beforeHas",
  "afterHas",
  "beforeDelete",
  "afterDelete",
  "beforeGetOrSet",
  "afterGetOrSet",
  "onError",
]);
export type CacheHookPoint = (typeof CACHE_HOOK_POINTS)[number];

export const CACHE_OVERRIDE_POINTS = overridePoints<CacheOverrideSignatures>()([
  "set",
  "has",
  "delete",
]);
export type CacheOverridePoint = (typeof CACHE_OVERRIDE_POINTS)[number];

export type CacheHooks = HooksOf<CacheHookSignatures>;
export type CacheOverrides = OverridesOf<CacheOverrideSignatures>;
export type CachePlugin = ExtensionPlugin<CacheHooks, CacheOverrides>;
export type CacheExtensions = Extensions<CacheHooks, CacheOverrides>;

export const CACHE_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/cache",
  options: { defaults: [] },
  adapters: {
    ports: [
      { port: "CachePort", registry: "CACHE_ADAPTERS" },
      { port: "RedisTransportPort", registry: "REDIS_PROVIDERS" },
    ],
  },
  hooks: {
    operations: CACHE_OPERATIONS,
    points: CACHE_HOOK_POINTS,
    entry: "extendCachePort",
  },
  overrides: { points: CACHE_OVERRIDE_POINTS, entry: "extendCachePort" },
  plugins: { entry: "extendCachePort" },
  legacy: [{ option: "onError", entry: "redisCache", rung: "overrides" }],
});
