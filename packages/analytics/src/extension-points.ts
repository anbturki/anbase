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
import type { AnalyticsPort, CaptureEvent } from "./analytics-port";

export const ANALYTICS_OPERATIONS = ["capture", "flush"] as const;
export type AnalyticsOperation = (typeof ANALYTICS_OPERATIONS)[number];
export const ANALYTICS_OPERATION = {
  capture: "capture",
  flush: "flush",
} as const satisfies Record<AnalyticsOperation, AnalyticsOperation>;

/** `flush()` takes no input; its hooks see `undefined`. */
export type AnalyticsFlushInput = undefined;

/** The adapter the event goes to; never its API key. */
export interface AnalyticsHookContext {
  readonly kind: AnalyticsPort["kind"];
}

export interface AnalyticsHookSignatures {
  beforeCapture: BeforeHook<CaptureEvent, AnalyticsHookContext>;
  afterCapture: AfterHook<CaptureEvent, void, AnalyticsHookContext>;
  beforeFlush: BeforeHook<AnalyticsFlushInput, AnalyticsHookContext>;
  afterFlush: AfterHook<AnalyticsFlushInput, void, AnalyticsHookContext>;
  onError: ErrorHook<AnalyticsOperation, AnalyticsHookContext>;
}

export interface AnalyticsOverrideSignatures {
  capture: Override<CaptureEvent, void>;
  flush: Override<AnalyticsFlushInput, void>;
}

export const ANALYTICS_HOOK_POINTS = hookPoints<AnalyticsHookSignatures>()([
  "beforeCapture",
  "afterCapture",
  "beforeFlush",
  "afterFlush",
  "onError",
]);
export type AnalyticsHookPoint = (typeof ANALYTICS_HOOK_POINTS)[number];

export const ANALYTICS_OVERRIDE_POINTS =
  overridePoints<AnalyticsOverrideSignatures>()(["capture", "flush"]);
export type AnalyticsOverridePoint = (typeof ANALYTICS_OVERRIDE_POINTS)[number];

export type AnalyticsHooks = HooksOf<AnalyticsHookSignatures>;
export type AnalyticsOverrides = OverridesOf<AnalyticsOverrideSignatures>;
export type AnalyticsPlugin = ExtensionPlugin<
  AnalyticsHooks,
  AnalyticsOverrides
>;
export type AnalyticsExtensions = Extensions<
  AnalyticsHooks,
  AnalyticsOverrides
>;

export const ANALYTICS_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/analytics",
  options: { defaults: ["POSTHOG_ANALYTICS_DEFAULTS"] },
  adapters: {
    ports: [
      {
        port: "AnalyticsPort",
        registry: "ANALYTICS_PROVIDERS",
        factory: "createAnalyticsPort",
      },
    ],
  },
  hooks: {
    operations: ANALYTICS_OPERATIONS,
    points: ANALYTICS_HOOK_POINTS,
    entry: "extendAnalyticsPort",
  },
  overrides: {
    points: ANALYTICS_OVERRIDE_POINTS,
    entry: "extendAnalyticsPort",
  },
  plugins: { entry: "extendAnalyticsPort" },
});
