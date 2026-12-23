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

export const REVERSE_PROXY_OPERATIONS = ["forward"] as const;
export type ReverseProxyOperation = (typeof REVERSE_PROXY_OPERATIONS)[number];
export const REVERSE_PROXY_OPERATION = {
  forward: "forward",
} as const satisfies Record<ReverseProxyOperation, ReverseProxyOperation>;

/** Hooks see the request and response only: no adapter settings reach them. */
export type ReverseProxyHookContext = Readonly<Record<never, never>>;

export interface ReverseProxyHookSignatures {
  beforeForward: BeforeHook<Request, ReverseProxyHookContext>;
  afterForward: AfterHook<Request, Response, ReverseProxyHookContext>;
  onError: ErrorHook<ReverseProxyOperation, ReverseProxyHookContext>;
}

export interface ReverseProxyOverrideSignatures {
  forward: Override<Request, Response>;
}

export const REVERSE_PROXY_HOOK_POINTS =
  hookPoints<ReverseProxyHookSignatures>()([
    "beforeForward",
    "afterForward",
    "onError",
  ]);
export type ReverseProxyHookPoint = (typeof REVERSE_PROXY_HOOK_POINTS)[number];

export const REVERSE_PROXY_OVERRIDE_POINTS =
  overridePoints<ReverseProxyOverrideSignatures>()(["forward"]);
export type ReverseProxyOverridePoint =
  (typeof REVERSE_PROXY_OVERRIDE_POINTS)[number];

export type ReverseProxyHooks = HooksOf<ReverseProxyHookSignatures>;
export type ReverseProxyOverrides = OverridesOf<ReverseProxyOverrideSignatures>;
export type ReverseProxyPlugin = ExtensionPlugin<
  ReverseProxyHooks,
  ReverseProxyOverrides
>;
export type ReverseProxyExtensions = Extensions<
  ReverseProxyHooks,
  ReverseProxyOverrides
>;

export const REVERSE_PROXY_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/reverse-proxy",
  options: { defaults: ["REVERSE_PROXY_DEFAULTS"] },
  adapters: {
    ports: [{ port: "ReverseProxyPort", registry: "REVERSE_PROXY_ADAPTERS" }],
  },
  hooks: {
    operations: REVERSE_PROXY_OPERATIONS,
    points: REVERSE_PROXY_HOOK_POINTS,
    entry: "extendReverseProxyPort",
  },
  overrides: {
    points: REVERSE_PROXY_OVERRIDE_POINTS,
    entry: "extendReverseProxyPort",
  },
  plugins: { entry: "extendReverseProxyPort" },
  legacy: [
    {
      option: "resolveUrl",
      entry: "createFetchReverseProxy",
      rung: "overrides",
    },
  ],
});
