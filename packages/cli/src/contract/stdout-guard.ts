import { Console } from "node:console";

/** Every console method that writes to stdout under Bun (console.trace, .table and .dir included). */
export const STDOUT_CONSOLE_METHODS = [
  "log",
  "info",
  "debug",
  "table",
  "dir",
  "trace",
] as const;
type StdoutConsoleMethod = (typeof STDOUT_CONSOLE_METHODS)[number];
type SavedConsole = Pick<Console, StdoutConsoleMethod>;

function saveConsole(): SavedConsole {
  const { log, info, debug, table, dir, trace } = console;
  return { log, info, debug, table, dir, trace };
}

function pointConsoleAt(target: SavedConsole): void {
  console.log = target.log;
  console.info = target.info;
  console.debug = target.debug;
  console.table = target.table;
  console.dir = target.dir;
  console.trace = target.trace;
}

function stderrConsole(): SavedConsole {
  const onStderr = new Console({
    stdout: process.stderr,
    stderr: process.stderr,
  });
  return {
    log: onStderr.log.bind(onStderr),
    info: onStderr.info.bind(onStderr),
    debug: onStderr.debug.bind(onStderr),
    table: onStderr.table.bind(onStderr),
    dir: onStderr.dir.bind(onStderr),
    trace: traceTo(onStderr),
  };
}

const TRACE_LABEL = "Trace:";
const OWN_FRAMES = 2;

// node:console's trace under Bun prints a bare "Error" and drops the message.
function traceTo(target: Console): Console["trace"] {
  return (...data: unknown[]) => {
    const frames = new Error().stack?.split("\n").slice(OWN_FRAMES) ?? [];
    target.error(TRACE_LABEL, ...data, `\n${frames.join("\n")}`);
  };
}

/**
 * Runs `work` with every JS-level stdout writer pointed at stderr, so the
 * only bytes on fd 1 are the ones written to it directly (the JSON
 * reporter's envelope). Nests: an inner call restores what the outer set.
 */
export async function withStdoutOnStderr<T>(
  work: () => Promise<T>,
): Promise<T> {
  const saved = saveConsole();
  const { write } = process.stdout;
  pointConsoleAt(stderrConsole());
  process.stdout.write = process.stderr.write.bind(process.stderr);
  try {
    return await work();
  } finally {
    pointConsoleAt(saved);
    process.stdout.write = write;
  }
}
