import { abortableSpawn, currentExecSignal, stopOnAbort } from "./exec-signal";

export class ExecError extends Error {
  constructor(
    message: string,
    readonly cmd: string,
    readonly args: readonly string[],
    readonly exitCode: number,
    readonly stdout: string,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "ExecError";
  }
}

/** Where a command that is not `silent` writes its stdout: the caller's stdout, or its stderr. */
export const EXEC_OUTPUTS = ["inherit", "stderr"] as const;
export type ExecOutput = (typeof EXEC_OUTPUTS)[number];
export const EXEC_OUTPUT = {
  inherit: "inherit",
  stderr: "stderr",
} as const satisfies Record<ExecOutput, ExecOutput>;

const STDERR_FD = 2;

export interface ExecOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Variables of the caller's environment the command does not get. */
  unset?: readonly string[];
  silent?: boolean;
  /** Ignored with `silent`; `inherit` by default. */
  output?: ExecOutput;
  /** Text piped to the command's standard input; none by default. */
  stdin?: string;
  /** Kills the command when it aborts. Default: the signal `withExecSignal` set, if any. */
  signal?: AbortSignal;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function stdoutTarget(opts: ExecOptions): "pipe" | "inherit" | number {
  if (opts.silent) return "pipe";
  if (opts.output === EXEC_OUTPUT.stderr) return STDERR_FD;
  return "inherit";
}

function commandEnv({
  env,
  unset = [],
}: ExecOptions): Record<string, string | undefined> {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !unset.includes(name),
  );
  return { ...Object.fromEntries(inherited), ...env };
}

export async function exec(
  cmd: string,
  args: readonly string[],
  opts: ExecOptions = {},
): Promise<ExecResult> {
  const signal = opts.signal ?? currentExecSignal();
  const proc = Bun.spawn([cmd, ...args], {
    ...abortableSpawn(signal),
    cwd: opts.cwd ?? process.cwd(),
    env: commandEnv(opts),
    stdin:
      opts.stdin === undefined
        ? undefined
        : new TextEncoder().encode(opts.stdin),
    stdout: stdoutTarget(opts),
    stderr: opts.silent ? "pipe" : "inherit",
  });
  const stop = stopOnAbort(proc, signal);

  async function streamToText(stream: unknown): Promise<string> {
    if (!stream || typeof stream === "number") return "";
    return await Bun.readableStreamToText(stream as ReadableStream<Uint8Array>);
  }

  const [stdout, stderr] = await Promise.all([
    opts.silent ? streamToText(proc.stdout) : Promise.resolve(""),
    opts.silent ? streamToText(proc.stderr) : Promise.resolve(""),
  ]);

  const exitCode = await proc.exited;
  stop();

  if (exitCode !== 0) {
    throw new ExecError(
      `Command failed: ${cmd} ${args.join(" ")} (exit ${exitCode})`,
      cmd,
      args,
      exitCode,
      stdout,
      stderr,
    );
  }

  return { stdout, stderr, exitCode };
}
