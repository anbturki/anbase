import type { CliError } from "./cli-error";
import type { EnvelopeCommand } from "./commands";
import type { EnvelopeData } from "./envelope";
import { OUTPUT_MODE, type OutputMode } from "./output-mode";
import { createHumanReporter } from "./reporters/human";
import { createJsonReporter, type TextSink } from "./reporters/json";

/** A command's result: the data the JSON envelope carries, and the text a person reads when the command did not print it already. */
export interface CommandResult {
  data: EnvelopeData;
  human?: string;
}

/** Where a run's result and errors go. Chosen once per run; commands never pick one. */
export interface Reporter {
  succeed(command: EnvelopeCommand, result: CommandResult): void;
  fail(
    command: EnvelopeCommand | undefined,
    error: CliError,
    data?: EnvelopeData,
  ): void;
}

export interface ReporterOptions {
  stdoutIsTTY: boolean;
  stdout?: TextSink;
}

export function selectReporter(
  mode: OutputMode,
  options: ReporterOptions,
): Reporter {
  switch (mode) {
    case OUTPUT_MODE.human:
      return createHumanReporter();
    case OUTPUT_MODE.json:
      return createJsonReporter({
        pretty: options.stdoutIsTTY,
        stdout: options.stdout,
      });
  }
}
