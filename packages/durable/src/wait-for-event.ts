import { MAX_TIMER_DELAY_MS } from "./step-options";

export interface WaitForEventOptions {
  /** Letters, digits, `-` and `_`, starting with a letter, digit or `_`; at most 100 characters. */
  readonly event: string;
  /** Whole milliseconds, from 1 second to 365 days. */
  readonly timeoutMs: number;
}

export interface SendEventInput {
  /** The run to wake: the `runId` its job context received. */
  readonly runId: string;
  readonly event: string;
  readonly payload: object;
  /**
   * Drops a repeat with the same key in process, for the life of the run. Workflows has no dedupe and ignores it.
   */
  readonly dedupeKey?: string;
}

// Cloudflare's event type rule (developers.cloudflare.com/workflows/build/events-and-parameters/).
export const EVENT_NAME_PATTERN = /^[a-zA-Z0-9_][a-zA-Z0-9-_]*$/;
export const MAX_EVENT_NAME_LENGTH = 100;

// Workflows accepts a waitForEvent timeout from 1 second to 365 days (same page).
export const MIN_WAIT_FOR_EVENT_MS = 1_000;
export const MAX_WAIT_FOR_EVENT_MS = 365 * 24 * 60 * 60 * 1_000;

export function assertEventName(label: string, event: string): void {
  const valid =
    event.length <= MAX_EVENT_NAME_LENGTH && EVENT_NAME_PATTERN.test(event);
  if (valid) return;
  throw new RangeError(
    `${label}: event must be letters, digits, - and _, starting with a letter, digit or _, at most ${MAX_EVENT_NAME_LENGTH} characters; got "${event}".`,
  );
}

export function assertWaitForEventOptions(options: WaitForEventOptions): void {
  assertEventName("waitForEvent", options.event);
  const { timeoutMs } = options;
  const inRange =
    Number.isInteger(timeoutMs) &&
    timeoutMs >= MIN_WAIT_FOR_EVENT_MS &&
    timeoutMs <= MAX_WAIT_FOR_EVENT_MS;
  if (inRange) return;
  throw new RangeError(
    `waitForEvent: timeoutMs must be a whole number from ${MIN_WAIT_FOR_EVENT_MS} to ${MAX_WAIT_FOR_EVENT_MS}, got ${timeoutMs}.`,
  );
}

export function assertSendEventInput(input: SendEventInput): void {
  assertEventName("sendEvent", input.event);
  if (input.runId === "") {
    throw new RangeError("sendEvent: runId must not be empty.");
  }
  const isObject = typeof input.payload === "object" && input.payload !== null;
  if (!isObject) {
    throw new TypeError("sendEvent: payload must be an object.");
  }
}

/**
 * In process, `sendEvent` refused an event: the run already holds the most
 * early events for that name its executor's `maxBufferedEvents` allows.
 */
export class EventBufferFullError extends Error {
  constructor(
    readonly runId: string,
    readonly event: string,
    readonly limit: number,
  ) {
    super(
      `sendEvent: run ${runId} already holds ${limit} "${event}" events no wait has taken; raise maxBufferedEvents or wait for them first.`,
    );
    this.name = new.target.name;
  }
}

/** Cancels a pending `longTimer`. */
export type CancelTimer = () => void;

/**
 * `setTimeout` past `MAX_TIMER_DELAY_MS` fires after 1 ms, so a longer delay
 * is chained in pieces no longer than that.
 */
export function longTimer(
  ms: number,
  fire: () => void,
  maxPiece = MAX_TIMER_DELAY_MS,
): CancelTimer {
  let handle: ReturnType<typeof setTimeout>;
  const schedule = (remaining: number) => {
    const piece = Math.min(remaining, maxPiece);
    handle = setTimeout(() => {
      if (remaining > piece) schedule(remaining - piece);
      else fire();
    }, piece);
  };
  schedule(ms);
  return () => clearTimeout(handle);
}
