import { exec, MANIFEST_PATH, type UpgradeExec } from "@anbase/scaffold";
import { VALUE_FLAG } from "../commands/flags";
import type { CliError, CliErrorInit } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { toCliError } from "../contract/error-map";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";
import { withStdoutOnStderr } from "../contract/stdout-guard";
import { printedFailure, printLabelled, stderrExec } from "./command-io";
import { unattendedInitLine } from "./init";

/**
 * Under --json, stdout holds only the envelope. `main` already guards the whole
 * run; this keeps the same guarantee for a command called directly (tests,
 * other callers).
 */
export async function withReservedStdout<T>(
  io: CommandIo,
  run: () => Promise<T>,
): Promise<T> {
  if (!io.json) return await run();
  return await withStdoutOnStderr(run);
}

/** The exec a command runs: a test seam first, else stderr-bound under --json, else the plain one. */
export function execFor(io: CommandIo, seam?: UpgradeExec): UpgradeExec {
  if (seam) return seam;
  return io.json ? stderrExec : exec;
}

/** `error <message>` and its detail lines in human mode, as the command always printed them. */
export function labelledFailure(
  io: CommandIo,
  init: Omit<CliErrorInit, "human">,
  details: readonly string[] = [],
): CliError {
  return printedFailure(io, init, () => printLabelled(init.message, details));
}

/** A typed error the command catches, coded through the same table `main` uses. */
export function failureFrom(
  io: CommandIo,
  err: unknown,
  details: readonly string[] = [],
): CliError {
  const mapped = toCliError(err);
  return labelledFailure(
    io,
    {
      code: mapped.code,
      message: mapped.message,
      param: mapped.param,
      hint: mapped.hint,
      next: mapped.next,
      missing: mapped.missing,
      cause: err,
    },
    details,
  );
}

const RUN_INIT_HINT = `Run \`${cliLine(CLI_COMMAND.init)}\` first, or use ${flagSpelling(VALUE_FLAG.cwd)} to point at an existing project.`;

/** No manifest at the project root: the command needs a scaffolded project. */
export function notAProjectFailure(
  io: CommandIo,
  cwd: string,
  details: readonly string[] = [RUN_INIT_HINT],
): CliError {
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.NOT_A_PROJECT,
      message: notAProjectMessage(cwd),
      hint: RUN_INIT_HINT,
      next: [
        nextStepIn(cwd, {
          command: unattendedInitLine(),
          when: "to scaffold a project in <app-name> under this directory, then re-run from there",
        }),
      ],
    },
    details,
  );
}

/** The one message every command prints when `cwd` holds no manifest. */
export function notAProjectMessage(cwd: string): string {
  return `No ${MANIFEST_PATH} found at ${cwd}`;
}
