import { missingArgumentError } from "../contract/argument-errors";
import type { CliError } from "../contract/cli-error";
import type { CommandIo } from "../contract/command-outcome";
import { printedFailure, printLabelled } from "./command-io";

/** How human output introduces a usage line. */
export const USAGE_PREFIX = "Usage: ";

export interface MissingArgument {
  /** The positional's name, without its angle brackets. */
  argument: string;
  message: string;
  /** The command's usage line, without a `Usage:` prefix. */
  usage: string;
  /** Where the command ran, so the step names its directory. */
  cwd?: string;
}

/**
 * A positional the command line left out, in `missingArgumentError`'s one
 * shape; human output prints the message, the usage line and `details`.
 */
export function missingArgumentFailure(
  io: CommandIo,
  missing: MissingArgument,
  details: readonly string[] = [],
): CliError {
  const error = missingArgumentError(missing);
  const usage = `${USAGE_PREFIX}${missing.usage}`;
  return printedFailure(
    io,
    {
      code: error.code,
      message: error.message,
      param: error.param,
      missing: error.missing,
      hint: error.hint,
      next: error.next,
    },
    () => printLabelled(error.message, [usage, ...details]),
  );
}
