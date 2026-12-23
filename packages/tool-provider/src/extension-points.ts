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
import type {
  ExecutionMode,
  ToolProviderConnectRequest,
  ToolProviderConnectResult,
  ToolProviderExecuteRequest,
  ToolProviderExecuteResult,
} from "./tool-provider-port";

export const TOOL_PROVIDER_OPERATIONS = ["execute", "startConnection"] as const;
export type ToolProviderOperation = (typeof TOOL_PROVIDER_OPERATIONS)[number];
export const TOOL_PROVIDER_OPERATION = {
  execute: "execute",
  startConnection: "startConnection",
} as const satisfies Record<ToolProviderOperation, ToolProviderOperation>;

/**
 * The provider the call goes to; the context itself never carries
 * credentials. In `executionMode: "credential"`, though, the *result*
 * `afterExecute` receives is the resolved credential material
 * (`ToolProviderExecuteResult.output`, see tool-provider-port.ts) - a
 * logging or metrics hook must check `executionMode` before writing it
 * anywhere.
 */
export interface ToolProviderHookContext {
  readonly provider: string;
  readonly executionMode: ExecutionMode;
}

export interface ToolProviderHookSignatures {
  beforeExecute: BeforeHook<
    ToolProviderExecuteRequest,
    ToolProviderHookContext
  >;
  afterExecute: AfterHook<
    ToolProviderExecuteRequest,
    ToolProviderExecuteResult,
    ToolProviderHookContext
  >;
  beforeStartConnection: BeforeHook<
    ToolProviderConnectRequest,
    ToolProviderHookContext
  >;
  afterStartConnection: AfterHook<
    ToolProviderConnectRequest,
    ToolProviderConnectResult,
    ToolProviderHookContext
  >;
  onError: ErrorHook<ToolProviderOperation, ToolProviderHookContext>;
}

export interface ToolProviderOverrideSignatures {
  execute: Override<ToolProviderExecuteRequest, ToolProviderExecuteResult>;
  startConnection: Override<
    ToolProviderConnectRequest,
    ToolProviderConnectResult
  >;
}

export const TOOL_PROVIDER_HOOK_POINTS =
  hookPoints<ToolProviderHookSignatures>()([
    "beforeExecute",
    "afterExecute",
    "beforeStartConnection",
    "afterStartConnection",
    "onError",
  ]);
export type ToolProviderHookPoint = (typeof TOOL_PROVIDER_HOOK_POINTS)[number];

export const TOOL_PROVIDER_OVERRIDE_POINTS =
  overridePoints<ToolProviderOverrideSignatures>()([
    "execute",
    "startConnection",
  ]);
export type ToolProviderOverridePoint =
  (typeof TOOL_PROVIDER_OVERRIDE_POINTS)[number];

export type ToolProviderHooks = HooksOf<ToolProviderHookSignatures>;
export type ToolProviderOverrides = OverridesOf<ToolProviderOverrideSignatures>;
export type ToolProviderPlugin = ExtensionPlugin<
  ToolProviderHooks,
  ToolProviderOverrides
>;
export type ToolProviderExtensions = Extensions<
  ToolProviderHooks,
  ToolProviderOverrides
>;

export const TOOL_PROVIDER_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/tool-provider",
  options: { defaults: [] },
  adapters: {
    ports: [
      {
        port: "ToolProvider",
        registry: "TOOL_PROVIDERS",
        factory: "createToolProviderPort",
      },
    ],
  },
  hooks: {
    operations: TOOL_PROVIDER_OPERATIONS,
    points: TOOL_PROVIDER_HOOK_POINTS,
    entry: "extendToolProvider",
  },
  overrides: {
    points: TOOL_PROVIDER_OVERRIDE_POINTS,
    entry: "extendToolProvider",
  },
  plugins: { entry: "extendToolProvider" },
});
