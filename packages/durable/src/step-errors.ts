/**
 * Thrown from a step to fail it for good: no executor retries the step.
 * `step.run` rejects with it.
 */
export class NonRetryableStepError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class StepTimeoutError extends Error {
  constructor(
    readonly stepId: string,
    readonly timeoutMs: number,
  ) {
    super(`step "${stepId}" did not finish within ${timeoutMs} ms`);
    this.name = new.target.name;
  }
}

/**
 * One attempt of `fn`, failed with a `StepTimeoutError` after `timeoutMs`.
 * The attempt's own work is not cancelled: JavaScript cannot stop a promise.
 */
export async function runAttempt<T>(
  stepId: string,
  fn: () => Promise<T> | T,
  timeoutMs: number | undefined,
): Promise<T> {
  if (timeoutMs === undefined) return fn();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new StepTimeoutError(stepId, timeoutMs)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([Promise.resolve().then(fn), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
