#!/usr/bin/env bun
import {
  configureColors,
  configurePrompts,
  type PromptIo,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG, flagBool, type ParsedArgv, scanArgv } from "./argv";
import { colorEnabledFor } from "./contract/color-mode";
import { toCliError } from "./contract/error-map";
import {
  OUTPUT_MODE,
  type OutputMode,
  outputModeOf,
} from "./contract/output-mode";
import { isCiEnv, promptModeOf } from "./contract/prompt-mode";
import { selectReporter } from "./contract/reporter";
import { lastResortFor, runReported } from "./contract/run-reported";
import { flagSpelling } from "./contract/spelling";
import { writeStdoutConsoleInFull } from "./contract/stdout-guard";
import { isEntryPoint } from "./entry-point";
import { withReservedStdout } from "./results/json-io";
import { envelopeCommandOf, runLine } from "./run-line";

/** Under --json stdout holds only the envelope, so prompt display (a module's notes included) goes to stderr. */
function promptIoOf(mode: OutputMode): PromptIo | undefined {
  if (mode !== OUTPUT_MODE.json) return undefined;
  return { output: process.stderr };
}

function selectPrompts(line: ParsedArgv, mode: OutputMode): void {
  configurePrompts(
    promptModeOf({
      stdinTTY: process.stdin.isTTY === true,
      stdoutTTY: process.stdout.isTTY === true,
      json: mode === OUTPUT_MODE.json,
      noInput: flagBool(line.flags, BOOLEAN_FLAG.noInput),
      yes: flagBool(line.flags, BOOLEAN_FLAG.yes),
      ci: isCiEnv(process.env),
    }),
    promptIoOf(mode),
  );
}

async function main(argv: readonly string[]): Promise<number> {
  const line = scanArgv(argv);
  const mode = outputModeOf(line);
  configureColors(colorEnabledFor(line));
  selectPrompts(line, mode);
  const reporter = selectReporter(mode, {
    stdoutIsTTY: process.stdout.isTTY === true,
  });
  const reported = {
    reporter,
    command: () => envelopeCommandOf(line),
    lastResort: lastResortFor(mode),
  };
  // Guards the whole run, module discovery and third-party modules included.
  const io = { json: mode === OUTPUT_MODE.json };
  return await withReservedStdout(io, () =>
    runReported(reported, () => runLine(line, io, reporter)),
  );
}

/** A failure before a reporter exists (argv scanning, a bug in main) still exits 1 with a message. */
function crashed(err: unknown): number {
  const error = toCliError(err);
  const json = process.argv.includes(flagSpelling(BOOLEAN_FLAG.json));
  const mode = json ? OUTPUT_MODE.json : OUTPUT_MODE.human;
  lastResortFor(mode)(undefined, error);
  return error.exit;
}

// Importing the package (its exports point here) must not run the CLI.
if (isEntryPoint(import.meta.url, process.argv[1])) {
  writeStdoutConsoleInFull();
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => process.exit(crashed(err)),
  );
}
