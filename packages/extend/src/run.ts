import { EXTENSION_ERROR_CODE, ExtensionError } from "./errors";
import {
  type AfterEvent,
  type AfterHook,
  type BeforeHook,
  type ErrorEvent,
  type ErrorHook,
  FAILURE_PHASE,
  type FailurePhase,
  hookPointName,
  type MaybePromise,
  ON_ERROR,
  type Override,
} from "./hook-types";

/** One port operation's hooks and override chain, as `composeExtensions` ordered them. */
export interface ExtendedOperation<Op extends string, Input, Result, Context> {
  readonly op: Op;
  readonly before: readonly BeforeHook<Input, Context>[];
  readonly after: readonly AfterHook<Input, Result, Context>[];
  readonly onError: readonly ErrorHook<Op, Context>[];
  readonly overrides: readonly Override<Input, Result>[];
  /**
   * What `after` and `onError` hooks are shown in place of the input, e.g. the
   * input with secrets redacted; the input itself when unset. When it throws
   * while a failure is reported, `onError` hooks are shown no input.
   */
  readonly present?: (input: Input) => MaybePromise<Input>;
}

/** True when nothing extends the operation, so a package can return its port unwrapped. */
export function isUnextended<Op extends string, Input, Result, Context>(
  operation: ExtendedOperation<Op, Input, Result, Context>,
): boolean {
  const lists = [
    operation.before,
    operation.after,
    operation.onError,
    operation.overrides,
  ];
  return lists.every((list) => !list.length);
}

// biome-ignore lint/suspicious/noConfusingVoidType: it narrows what a BeforeHook returns.
function isReplacement<Input>(value: Input | void): value is Input {
  return value !== undefined;
}

async function applyBefore<Input, Context>(
  hooks: readonly BeforeHook<Input, Context>[],
  input: Input,
  context: Context,
): Promise<Input> {
  let current = input;
  for (const hook of hooks) {
    const replacement = await hook(current, context);
    if (isReplacement(replacement)) current = replacement;
  }
  return current;
}

/** The last override is outermost; each one's `next` is the one before it, ending in `impl`. */
export function chainOverrides<Input, Result>(
  overrides: readonly Override<Input, Result>[],
  impl: (input: Input) => Promise<Result>,
): (input: Input) => Promise<Result> {
  let run = impl;
  for (const override of overrides) {
    const next = run;
    run = async (input) => override(input, next);
  }
  return run;
}

async function reportFailure<Op extends string, Context>(
  hooks: readonly ErrorHook<Op, Context>[],
  error: unknown,
  event: ErrorEvent<Op, Context>,
): Promise<void> {
  const failures: unknown[] = [];
  for (const hook of hooks) {
    try {
      await hook(error, event);
    } catch (failure) {
      failures.push(failure);
    }
  }
  if (!failures.length) return;
  throw new ExtensionError(
    `An onError hook threw while handling a failed ${event.op}.`,
    {
      code: EXTENSION_ERROR_CODE.HOOK_FAILED,
      point: ON_ERROR,
      hint: "Fix the onError hook; the operation's own error is in original.",
      cause: failures[0],
      original: error,
    },
  );
}

async function notifyAfter<Op extends string, Input, Result, Context>(
  operation: ExtendedOperation<Op, Input, Result, Context>,
  result: Result,
  event: AfterEvent<Input, Context>,
): Promise<void> {
  const failures: unknown[] = [];
  for (const hook of operation.after) {
    try {
      await hook(result, event);
    } catch (failure) {
      failures.push(failure);
    }
  }
  if (!failures.length) return;
  throw new ExtensionError(`A hook threw after ${operation.op} completed.`, {
    code: EXTENSION_ERROR_CODE.HOOK_FAILED,
    point: hookPointName("after", operation.op),
    hint: `The ${operation.op} completed and its result is in result: fix the hook rather than retrying the call.`,
    cause: failures[0],
    operationCompleted: true,
    result,
  });
}

// A failure is reported to every onError hook even when presenting its
// input throws too: the hooks are then shown no input at all.
async function shownOrNothing<Input>(
  present: (input: Input) => MaybePromise<Input>,
  input: Input,
): Promise<Input | undefined> {
  try {
    return await present(input);
  } catch {
    return undefined;
  }
}

/**
 * Runs one call: before hooks (each may replace the input or throw to refuse),
 * the override chain over `impl`, then every after hook. On a failure before or
 * in the operation, every onError hook runs and the original error is rethrown.
 */
export async function runExtended<
  Op extends string,
  Input,
  Result,
  Context extends object,
>(
  operation: ExtendedOperation<Op, Input, Result, Context>,
  input: Input,
  context: Context,
  impl: (input: Input) => Promise<Result>,
): Promise<Result> {
  const shown = operation.present ?? ((value: Input) => value);
  let current = input;
  let phase: FailurePhase = FAILURE_PHASE.before;
  let result: Result;
  try {
    current = await applyBefore(operation.before, current, context);
    phase = FAILURE_PHASE.operation;
    result = await chainOverrides(operation.overrides, impl)(current);
  } catch (error) {
    const event = {
      ...context,
      op: operation.op,
      phase,
      input: await shownOrNothing(shown, current),
    };
    await reportFailure(operation.onError, error, event);
    throw error;
  }
  await notifyAfter(operation, result, {
    ...context,
    input: await shown(current),
  });
  return result;
}
