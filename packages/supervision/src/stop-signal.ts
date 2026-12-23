import type { StopSignal } from "./ports";

/**
 * `onStop` invokes its handler synchronously, inline, when registered after
 * `stop()` has already fired - never on a later microtask. A handler that
 * arrives late still needs to run before the registering code moves on (for
 * example a subsystem wiring its own cleanup right as shutdown begins), and a
 * microtask delay would let that code observe `stopped: true` while its own
 * cleanup handler is still queued.
 */
export function createStopSignal(): StopSignal {
  let stopped = false;
  const handlers: Array<() => void> = [];

  return {
    get stopped() {
      return stopped;
    },
    onStop(handler) {
      if (stopped) {
        handler();
        return;
      }
      handlers.push(handler);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      for (const handler of handlers) handler();
    },
  };
}
