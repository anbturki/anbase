import {
  EXEC_OUTPUT,
  exec,
  type Logger,
  type UpgradeExec,
} from "@anbase/scaffold";
import { colors } from "../colors";
import {
  CliError,
  type CliErrorInit,
  HUMAN_STYLE,
} from "../contract/cli-error";
import { EXIT_CODES } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import type { EnvelopeData } from "../contract/envelope";
import { ERROR_LABEL, WARN_LABEL } from "../contract/spelling";

/** How a command talks when called outside `main`, as the CLI always printed. */
export const HUMAN_IO: CommandIo = { json: false };

const DETAIL_INDENT = "       ";

/** The exit code an outcome stands for, for callers that print nothing themselves. */
export function outcomeExit<T extends EnvelopeData>(
  outcome: CommandOutcome<T>,
): number {
  return outcome.failure?.exit ?? EXIT_CODES.ok;
}

/**
 * A failure the command prints itself in human mode, exactly as it always
 * did; the reporter then stays silent. Under --json nothing is printed.
 */
export function printedFailure(
  io: CommandIo,
  init: Omit<CliErrorInit, "human">,
  printHuman: () => void,
): CliError {
  if (!io.json) printHuman();
  return new CliError({ ...init, human: { style: HUMAN_STYLE.silent } });
}

/** `error <message>`, then each detail on its own indented line, on stderr. */
export function printLabelled(
  message: string,
  details: readonly string[],
): void {
  console.error(colors.red(ERROR_LABEL), message);
  for (const detail of details) console.error(`${DETAIL_INDENT}${detail}`);
}

/** Module progress for a --json run, on stderr, so stdout holds only the envelope. */
export function stderrLogger(): Logger {
  return {
    info(message) {
      console.error(`${colors.cyan("info")} ${message}`);
    },
    warn(message) {
      console.error(`${colors.yellow(WARN_LABEL)} ${message}`);
    },
    error(message) {
      console.error(`${colors.red(ERROR_LABEL)} ${message}`);
    },
    debug() {},
    step(message) {
      console.error(`${colors.green("◇")} ${message}`);
    },
  };
}

/**
 * `run` with every command's output on stderr instead of the caller's stdout,
 * so a --json run's stdout holds only the envelope.
 */
export function withOutputOnStderr(run: UpgradeExec): UpgradeExec {
  return (cmd, args, opts) =>
    run(cmd, args, { ...opts, output: EXEC_OUTPUT.stderr });
}

export const stderrExec: UpgradeExec = withOutputOnStderr(exec);

/** The `createCtx` streams a command passes: stderr under --json, the defaults otherwise. */
export function ctxStreams(io: CommandIo): {
  log?: Logger;
  exec?: typeof exec;
} {
  if (!io.json) return {};
  return { log: stderrLogger(), exec: stderrExec };
}
