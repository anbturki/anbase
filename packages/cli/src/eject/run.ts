import { ExecError, exec, type UpgradeExec } from "@anbase/scaffold";
import { EjectCommandError } from "./errors";

/** Runs a program with an argument list (never through a shell); injected in tests. */
export type CommandRunner = UpgradeExec;

export const defaultRunner: CommandRunner = (cmd, args, opts) =>
  exec(cmd, args, opts);

/** Runs quietly and returns stdout; a failure becomes an `EjectCommandError` carrying stderr. */
export async function runQuiet(
  run: CommandRunner,
  step: string,
  cmd: string,
  args: readonly string[],
  cwd: string,
): Promise<string> {
  try {
    const result = await run(cmd, args, { cwd, silent: true });
    return result.stdout;
  } catch (err) {
    if (err instanceof ExecError) {
      throw new EjectCommandError(step, err.stderr || err.stdout);
    }
    throw err;
  }
}

/** `run` with `env` added to every command's environment. */
export function withEnv(
  run: CommandRunner,
  env: Record<string, string>,
): CommandRunner {
  return (cmd, args, opts) =>
    run(cmd, args, { ...opts, env: { ...opts?.env, ...env } });
}

/** A command as a user would type it; arguments with spaces or quotes are JSON-quoted. */
export function displayCommand(cmd: string, args: readonly string[]): string {
  const shown = args.map((arg) =>
    /[\s"']/.test(arg) ? JSON.stringify(arg) : arg,
  );
  return [cmd, ...shown].join(" ");
}
