export type MaybePromise<T> = T | Promise<T>;

export type OneOrMany<T> = T | readonly T[];

/** Returns a replacement input, or nothing to keep it. Throws a coded error to refuse the call. */
export type BeforeHook<Input, Context> = (
  input: Input,
  context: Context,
  // biome-ignore lint/suspicious/noConfusingVoidType: `undefined` would refuse a hook written as `() => { log() }`, which only observes.
) => MaybePromise<Input | void>;

export type AfterEvent<Input, Context> = Context & { readonly input: Input };

/** Runs after the operation succeeded; it observes, and its return value is ignored. */
export type AfterHook<Input, Result, Context> = (
  result: Result,
  event: AfterEvent<Input, Context>,
) => MaybePromise<void>;

export const FAILURE_PHASES = ["before", "operation"] as const;
export type FailurePhase = (typeof FAILURE_PHASES)[number];
export const FAILURE_PHASE = {
  before: "before",
  operation: "operation",
} as const satisfies Record<FailurePhase, FailurePhase>;

export type ErrorEvent<Op extends string, Context> = Context & {
  readonly op: Op;
  readonly phase: FailurePhase;
  readonly input: unknown;
};

/** Sees every failure of a call, a refusing before hook included; the original error is rethrown after it. */
export type ErrorHook<Op extends string, Context> = (
  error: unknown,
  event: ErrorEvent<Op, Context>,
) => MaybePromise<void>;

/** Replaces one named step; `next` is the default, or the override registered before this one. */
export type Override<Input, Output> = (
  input: Input,
  next: (input: Input) => Promise<Output>,
) => MaybePromise<Output>;

export const HOOK_PHASES = ["before", "after"] as const;
export type HookPhase = (typeof HOOK_PHASES)[number];

export const ON_ERROR = "onError";

/** `beforeSend` | `afterSend` | `onError` for the operation `send`. */
export type HookPointName<Op extends string> =
  | `${HookPhase}${Capitalize<Op>}`
  | typeof ON_ERROR;

export type HooksOf<Signatures> = {
  readonly [K in keyof Signatures]?: OneOrMany<Signatures[K]>;
};

export type OverridesOf<Signatures> = {
  readonly [K in keyof Signatures]?: Signatures[K];
};

/** The hook point name of `phase` for `op`: `hookPointName("before", "send")` is `beforeSend`. */
export function hookPointName(phase: HookPhase, op: string): string {
  return `${phase}${op.charAt(0).toUpperCase()}${op.slice(1)}`;
}
