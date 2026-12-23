import type { CliError } from "./cli-error";
import { EXIT_CODES } from "./codes";
import type { EnvelopeCommand } from "./commands";
import type { EnvelopeData } from "./envelope";
import type { Reporter } from "./reporter";

/** How a command was asked to talk: under --json it writes nothing to stdout itself. */
export interface CommandIo {
  json: boolean;
}

/**
 * What a converted command returns: its typed data, and the failure when it ran
 * but did not succeed. A failure the command already printed in human mode uses
 * the silent human style.
 */
export interface CommandOutcome<T extends EnvelopeData> {
  data: T;
  failure?: CliError;
}

export function reportOutcome<T extends EnvelopeData>(
  reporter: Reporter,
  command: EnvelopeCommand,
  outcome: CommandOutcome<T>,
): number {
  if (outcome.failure !== undefined) {
    reporter.fail(command, outcome.failure, outcome.data);
    return outcome.failure.exit;
  }
  reporter.succeed(command, { data: outcome.data });
  return EXIT_CODES.ok;
}
