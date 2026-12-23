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
import type { AdmitResult } from "./rate-limiter-port";

export const RATE_LIMIT_OPERATIONS = ["admit", "reset"] as const;
export type RateLimitOperation = (typeof RATE_LIMIT_OPERATIONS)[number];
export const RATE_LIMIT_OPERATION = {
  admit: "admit",
  reset: "reset",
} as const satisfies Record<RateLimitOperation, RateLimitOperation>;

/** The key an `admit` or `reset` call names. */
export interface RateLimitKeyInput {
  readonly key: string;
}

/** Hooks see the key and the outcome only: no adapter settings reach them. */
export type RateLimitHookContext = Readonly<Record<never, never>>;

export interface RateLimitHookSignatures {
  beforeAdmit: BeforeHook<RateLimitKeyInput, RateLimitHookContext>;
  afterAdmit: AfterHook<RateLimitKeyInput, AdmitResult, RateLimitHookContext>;
  beforeReset: BeforeHook<RateLimitKeyInput, RateLimitHookContext>;
  afterReset: AfterHook<RateLimitKeyInput, void, RateLimitHookContext>;
  onError: ErrorHook<RateLimitOperation, RateLimitHookContext>;
}

export interface RateLimitOverrideSignatures {
  admit: Override<RateLimitKeyInput, AdmitResult>;
  reset: Override<RateLimitKeyInput, void>;
}

export const RATE_LIMIT_HOOK_POINTS = hookPoints<RateLimitHookSignatures>()([
  "beforeAdmit",
  "afterAdmit",
  "beforeReset",
  "afterReset",
  "onError",
]);
export type RateLimitHookPoint = (typeof RATE_LIMIT_HOOK_POINTS)[number];

export const RATE_LIMIT_OVERRIDE_POINTS =
  overridePoints<RateLimitOverrideSignatures>()(["admit", "reset"]);
export type RateLimitOverridePoint =
  (typeof RATE_LIMIT_OVERRIDE_POINTS)[number];

export type RateLimitHooks = HooksOf<RateLimitHookSignatures>;
export type RateLimitOverrides = OverridesOf<RateLimitOverrideSignatures>;
export type RateLimitPlugin = ExtensionPlugin<
  RateLimitHooks,
  RateLimitOverrides
>;
export type RateLimitExtensions = Extensions<
  RateLimitHooks,
  RateLimitOverrides
>;

export const RATE_LIMIT_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/rate-limit",
  options: { defaults: ["MEMORY_RATE_LIMITER_DEFAULTS"] },
  adapters: {
    ports: [{ port: "RateLimiterPort", registry: "RATE_LIMIT_ADAPTERS" }],
  },
  hooks: {
    operations: RATE_LIMIT_OPERATIONS,
    points: RATE_LIMIT_HOOK_POINTS,
    entry: "extendRateLimiterPort",
  },
  overrides: {
    points: RATE_LIMIT_OVERRIDE_POINTS,
    entry: "extendRateLimiterPort",
  },
  plugins: { entry: "extendRateLimiterPort" },
});
