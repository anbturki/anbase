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
  DispatchResult,
  DurableJob,
  ExecutionKind,
  RunJobOptions,
} from "./durable-executor-port";
import type { SendEventInput } from "./wait-for-event";

export const DURABLE_OPERATIONS = ["run", "dispatch", "sendEvent"] as const;
export type DurableOperation = (typeof DURABLE_OPERATIONS)[number];
export const DURABLE_OPERATION = {
  run: "run",
  dispatch: "dispatch",
  sendEvent: "sendEvent",
} as const satisfies Record<DurableOperation, DurableOperation>;

/** A `run(job, input, options)` call. */
export interface DurableRunInput {
  readonly job: DurableJob<unknown>;
  readonly input: unknown;
  readonly options?: RunJobOptions;
}

/** A `dispatch(eventName, data, options)` call. */
export interface DurableDispatchInput {
  readonly eventName: string;
  readonly data: unknown;
  readonly options?: RunJobOptions;
}

/** The executor the call goes to, read when the call starts. */
export interface DurableHookContext {
  readonly kind: ExecutionKind;
}

export interface DurableHookSignatures {
  beforeRun: BeforeHook<DurableRunInput, DurableHookContext>;
  afterRun: AfterHook<DurableRunInput, void, DurableHookContext>;
  beforeDispatch: BeforeHook<DurableDispatchInput, DurableHookContext>;
  afterDispatch: AfterHook<
    DurableDispatchInput,
    DispatchResult,
    DurableHookContext
  >;
  beforeSendEvent: BeforeHook<SendEventInput, DurableHookContext>;
  afterSendEvent: AfterHook<SendEventInput, void, DurableHookContext>;
  onError: ErrorHook<DurableOperation, DurableHookContext>;
}

export interface DurableOverrideSignatures {
  run: Override<DurableRunInput, void>;
  dispatch: Override<DurableDispatchInput, DispatchResult>;
  sendEvent: Override<SendEventInput, void>;
}

export const DURABLE_HOOK_POINTS = hookPoints<DurableHookSignatures>()([
  "beforeRun",
  "afterRun",
  "beforeDispatch",
  "afterDispatch",
  "beforeSendEvent",
  "afterSendEvent",
  "onError",
]);
export type DurableHookPoint = (typeof DURABLE_HOOK_POINTS)[number];

export const DURABLE_OVERRIDE_POINTS =
  overridePoints<DurableOverrideSignatures>()(["run", "dispatch", "sendEvent"]);
export type DurableOverridePoint = (typeof DURABLE_OVERRIDE_POINTS)[number];

export type DurableHooks = HooksOf<DurableHookSignatures>;
export type DurableOverrides = OverridesOf<DurableOverrideSignatures>;
export type DurablePlugin = ExtensionPlugin<DurableHooks, DurableOverrides>;
export type DurableExtensions = Extensions<DurableHooks, DurableOverrides>;

export const DURABLE_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/durable",
  options: { defaults: ["IN_PROCESS_DEFAULTS"] },
  adapters: {
    ports: [{ port: "DurableExecutor", registry: "EXECUTION_KINDS" }],
  },
  hooks: {
    operations: DURABLE_OPERATIONS,
    points: DURABLE_HOOK_POINTS,
    entry: "extendDurableExecutor",
  },
  overrides: {
    points: DURABLE_OVERRIDE_POINTS,
    entry: "extendDurableExecutor",
  },
  plugins: { entry: "extendDurableExecutor" },
  legacy: [
    { option: "aroundStep", entry: "runDurableJob", rung: "overrides" },
    { option: "isWaitTimeout", entry: "runDurableJob", rung: "overrides" },
  ],
});
