import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import type {
  DispatchResult,
  DurableExecutor,
  DurableJob,
  ExecutionKind,
  RunJobOptions,
} from "./durable-executor-port";
import {
  DURABLE_HOOK_POINTS,
  DURABLE_OPERATION,
  DURABLE_OVERRIDE_POINTS,
  type DurableDispatchInput,
  type DurableExtensions,
  type DurableHookContext,
  type DurableHookSignatures,
  type DurableOperation,
  type DurableOverrideSignatures,
  type DurableRunInput,
} from "./extension-points";
import type { SendEventInput } from "./wait-for-event";

/**
 * `executor` with hooks, overrides and plugins around `run`, `dispatch` and
 * `sendEvent`; `register` passes straight through. Hooks run where the call
 * is made, not inside the job: wrap steps with `runDurableJob`'s
 * `aroundStep`. With nothing to add, returns `executor` itself.
 */
export function extendDurableExecutor(
  executor: DurableExecutor,
  extensions: DurableExtensions,
): DurableExecutor {
  const composed = composeExtensions<
    DurableHookSignatures,
    DurableOverrideSignatures
  >(extensions, {
    hooks: DURABLE_HOOK_POINTS,
    overrides: DURABLE_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  const run: ExtendedOperation<
    DurableOperation,
    DurableRunInput,
    void,
    DurableHookContext
  > = {
    op: DURABLE_OPERATION.run,
    before: composed.hooks("beforeRun"),
    after: composed.hooks("afterRun"),
    onError,
    overrides: composed.overrides("run"),
  };
  const dispatch: ExtendedOperation<
    DurableOperation,
    DurableDispatchInput,
    DispatchResult,
    DurableHookContext
  > = {
    op: DURABLE_OPERATION.dispatch,
    before: composed.hooks("beforeDispatch"),
    after: composed.hooks("afterDispatch"),
    onError,
    overrides: composed.overrides("dispatch"),
  };
  const sendEvent: ExtendedOperation<
    DurableOperation,
    SendEventInput,
    void,
    DurableHookContext
  > = {
    op: DURABLE_OPERATION.sendEvent,
    before: composed.hooks("beforeSendEvent"),
    after: composed.hooks("afterSendEvent"),
    onError,
    overrides: composed.overrides("sendEvent"),
  };
  const nothingAdded =
    isUnextended(run) && isUnextended(dispatch) && isUnextended(sendEvent);
  if (nothingAdded) return executor;

  // Read per call: a request-scoped executor changes kind between calls.
  const context = (): DurableHookContext => ({ kind: executor.kind });

  return {
    get kind(): ExecutionKind {
      return executor.kind;
    },
    register(jobs) {
      executor.register(jobs);
    },
    run<TInput>(
      job: DurableJob<TInput>,
      input: TInput,
      options?: RunJobOptions,
    ): Promise<void> {
      return runExtended(run, { job, input, options }, context(), (call) =>
        executor.run(call.job, call.input, call.options),
      );
    },
    dispatch(eventName, data, options) {
      return runExtended(
        dispatch,
        { eventName, data, options },
        context(),
        (call) => executor.dispatch(call.eventName, call.data, call.options),
      );
    },
    sendEvent(input) {
      return runExtended(sendEvent, input, context(), (call) =>
        executor.sendEvent(call),
      );
    },
  };
}
