import { colors } from "../colors";
import type { CliError } from "./cli-error";
import type { EnvelopeCommand } from "./commands";
import { ENVELOPE_VERSION } from "./envelope";
import { toCliError } from "./error-map";
import { OUTPUT_MODE, type OutputMode } from "./output-mode";
import type { Reporter } from "./reporter";
import type { TextSink } from "./reporters/json";
import { ERROR_LABEL } from "./spelling";
import { writeAll } from "./write-all";

const STDOUT_FD = 1;

/** Reports a failure the reporter itself could not report. */
export type LastResort = (
  command: EnvelopeCommand | undefined,
  error: CliError,
) => void;

const stdoutSink: TextSink = {
  write(text) {
    writeAll(STDOUT_FD, text);
  },
};

/** Built from strings only, so it always serializes. */
function minimalEnvelope(
  command: EnvelopeCommand | undefined,
  error: CliError,
): string {
  return JSON.stringify({
    v: ENVELOPE_VERSION,
    ok: false,
    command,
    error: { code: error.code, message: error.message },
  });
}

export function lastResortFor(
  mode: OutputMode,
  stdout: TextSink = stdoutSink,
): LastResort {
  switch (mode) {
    case OUTPUT_MODE.json:
      return (command, error) => {
        stdout.write(`${minimalEnvelope(command, error)}\n`);
      };
    case OUTPUT_MODE.human:
      return (_command, error) => {
        console.error(colors.red(ERROR_LABEL), error.message);
      };
  }
}

export interface ReportedRun {
  reporter: Reporter;
  /** The command a failure names; read only when the run fails. */
  command: () => EnvelopeCommand | undefined;
  lastResort: LastResort;
}

/** Reports `error`; if the reporter throws (a value JSON cannot hold), the last resort reports that instead. */
export function reportFailure(run: ReportedRun, error: CliError): number {
  const command = run.command();
  try {
    run.reporter.fail(command, error);
    return error.exit;
  } catch (reportError) {
    const internal = toCliError(reportError);
    run.lastResort(command, internal);
    return internal.exit;
  }
}

/** Runs `work`, turning anything it throws into exactly one reported failure and its exit code. */
export async function runReported(
  run: ReportedRun,
  work: () => Promise<number>,
): Promise<number> {
  try {
    return await work();
  } catch (err) {
    return reportFailure(run, toCliError(err));
  }
}
