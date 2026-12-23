import { AsyncLocalStorage } from "node:async_hooks";

const ambient = new AsyncLocalStorage<AbortSignal>();

/** How long a process group gets after SIGTERM before SIGKILL. */
export const EXEC_KILL_GRACE_MS = 2000;

/**
 * Runs `work` so that every command `exec` starts inside it is killed when
 * `signal` aborts: a caller that runs commands in-process (an MCP server)
 * can stop a hung install without threading a signal through every module.
 */
export function withExecSignal<T>(
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  return ambient.run(signal, work);
}

/** The signal `withExecSignal` set for the current call, if any. */
export function currentExecSignal(): AbortSignal | undefined {
  return ambient.getStore();
}

interface Killable {
  readonly pid: number;
  readonly exited: Promise<number>;
  kill(signal?: NodeJS.Signals): void;
}

function killGroup(proc: Killable, signal: NodeJS.Signals): void {
  try {
    process.kill(-proc.pid, signal);
  } catch {
    proc.kill(signal);
  }
}

/**
 * Kills `proc` and everything it started when `signal` aborts: SIGTERM to
 * its process group, then SIGKILL after `EXEC_KILL_GRACE_MS` while it is
 * still running. `proc` must be spawned with `abortableSpawn(signal)`, so
 * the group is its own. Returns the function that stops listening.
 * Listening, rather than Bun.spawn's own `signal` option, works with any
 * AbortSignal implementation (Bun.spawn refuses a DOM shim's).
 */
export function stopOnAbort(
  proc: Killable,
  signal: AbortSignal | undefined,
): () => void {
  if (signal === undefined) return () => {};
  let exited = false;
  void proc.exited.then(() => {
    exited = true;
  });
  const kill = () => {
    killGroup(proc, "SIGTERM");
    setTimeout(() => {
      if (!exited) killGroup(proc, "SIGKILL");
    }, EXEC_KILL_GRACE_MS).unref();
  };
  if (signal.aborted) kill();
  signal.addEventListener("abort", kill, { once: true });
  return () => signal.removeEventListener("abort", kill);
}

/**
 * Spawn options for a command `signal` may stop: its own process group, so
 * the whole tree can be killed. Only then, since a detached child no longer
 * gets the terminal's Ctrl-C.
 */
export function abortableSpawn(signal: AbortSignal | undefined): {
  detached: boolean;
} {
  return { detached: signal !== undefined };
}
