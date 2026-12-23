import type {
  DispatchResult,
  DurableExecutor,
  DurableJob,
  ExecutionKind,
  RunJobOptions,
} from "./durable-executor-port";
import type { SendEventInput } from "./wait-for-event";

export interface RequestScopedExecutorOptions {
  /**
   * The executor for the current call, or undefined to use the fallback.
   * Read per call: a Workflow binding exists only inside a Worker call.
   */
  resolve: () => DurableExecutor | undefined;
  /** Built lazily, once, the first time `resolve` returns undefined. */
  fallback: () => DurableExecutor;
}

/**
 * An executor chosen per call: `resolve` names the one for the current call
 * (a Workflows executor inside a Worker), and every other call goes to the
 * lazy `fallback` (in process under Bun).
 */
export function createRequestScopedExecutor(
  options: RequestScopedExecutorOptions,
): DurableExecutor {
  let fallback: DurableExecutor | undefined;

  function fallbackExecutor(): DurableExecutor {
    fallback ??= options.fallback();
    return fallback;
  }

  function current(): DurableExecutor {
    return options.resolve() ?? fallbackExecutor();
  }

  return {
    get kind(): ExecutionKind {
      return current().kind;
    },
    register(jobs) {
      current().register(jobs);
    },
    run<TInput>(
      job: DurableJob<TInput>,
      input: TInput,
      runOptions?: RunJobOptions,
    ): Promise<void> {
      return current().run(job, input, runOptions);
    },
    dispatch(
      eventName: string,
      data: unknown,
      runOptions?: RunJobOptions,
    ): Promise<DispatchResult> {
      return current().dispatch(eventName, data, runOptions);
    },
    sendEvent(input: SendEventInput): Promise<void> {
      return current().sendEvent(input);
    },
  };
}
