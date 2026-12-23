import {
  DEFAULT_SEEDED_REMOVAL,
  MANIFEST_PATH,
  type Module,
  ModuleHookError,
  ModuleNotRemovableError,
  ModuleRevertError,
  prompts,
  SEEDED_REMOVAL,
  type SeededPaths,
  type SeededRemoval,
} from "@anbase/scaffold";
import { AnswerError } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import type { CliError, CliNextStep } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";
import { printedFailure } from "../results/command-io";
import { VALUE_FLAG } from "./flags";

const SEEDED_FLAG = flagSpelling(VALUE_FLAG.seeded);

/** Re-runs the removal unattended: `--yes` confirms it and keeps the seeded files. */
function removeNext(moduleId: string, cwd: string): CliNextStep {
  return nextStepIn(cwd, {
    command: cliLine(
      CLI_COMMAND.remove,
      moduleId,
      flagSpelling(BOOLEAN_FLAG.yes),
    ),
    when: "after fixing the cause",
  });
}

function hookRecovery(err: ModuleHookError, targetId: string): string {
  const again = `re-run \`${cliLine(CLI_COMMAND.remove, targetId)}\``;
  if (!(err.cause instanceof AnswerError)) return `Fix the cause and ${again}.`;
  const redo = cliLine(
    CLI_COMMAND.add,
    err.observerId,
    flagSpelling(BOOLEAN_FLAG.force),
    flagSpelling(VALUE_FLAG.answer),
    `${err.observerId}.<key>=<value>`,
  );
  return `Change the ${err.observerId} answer the error names (\`${redo}\`), then ${again}.`;
}

function revertedFailure(
  io: CommandIo,
  err: ModuleHookError | ModuleRevertError,
  targetId: string,
  cwd: string,
): CliError {
  const hook = err instanceof ModuleHookError;
  const detail = hook
    ? `Manifest left unchanged; ${err.observerId} may have rewritten files before it failed. ${hookRecovery(err, targetId)}`
    : `Manifest left unchanged. Fix the issue and re-run \`${cliLine(CLI_COMMAND.remove, targetId)}\`.`;
  const code = hook
    ? CLI_ERROR_CODE.MODULE_HOOK_FAILED
    : CLI_ERROR_CODE.MODULE_REVERT_FAILED;
  return printedFailure(
    io,
    {
      code,
      message: err.message,
      hint: detail,
      next: [removeNext(targetId, cwd)],
      cause: err,
    },
    () => prompts.outro(colors.red(`${err.message}\n  ${detail}`)),
  );
}

/** A revert error as the command's failure; `undefined` for an error it does not know. */
export function revertFailure(
  io: CommandIo,
  err: unknown,
  targetId: string,
  cwd: string,
): CliError | undefined {
  // Unreachable while revert() is checked before the call, kept for an
  // exhaustive surface.
  if (err instanceof ModuleNotRemovableError) {
    return printedFailure(
      io,
      {
        code: CLI_ERROR_CODE.MODULE_NOT_REMOVABLE,
        message: err.message,
        cause: err,
      },
      () => prompts.outro(colors.red(err.message)),
    );
  }
  const reverted =
    err instanceof ModuleHookError || err instanceof ModuleRevertError;
  if (reverted) return revertedFailure(io, err, targetId, cwd);
  return undefined;
}

/**
 * Seeded files hold the project's own code, so they are kept unless the
 * user says otherwise; `--yes` confirms the removal, not the loss of that
 * code.
 */
export async function askSeededRemoval(
  created: readonly string[],
  yes: boolean,
): Promise<SeededRemoval> {
  if (!created.length || yes) return DEFAULT_SEEDED_REMOVAL;
  const remove = await prompts.confirm({
    message: `Also delete the ${created.length} seeded file(s) anbase created? They hold your own code; No keeps them.`,
    initialValue: false,
    unattended: false,
  });
  if (remove) return SEEDED_REMOVAL.delete;
  return SEEDED_REMOVAL.keep;
}

export interface PlanInput {
  target: Module;
  applied: string;
  cwd: string;
  seeded: SeededPaths;
  /** `--seeded`, when given; unset, the plan says the choice is still open. */
  removal?: SeededRemoval;
}

function seededLine(path: string, removal: SeededRemoval | undefined): string {
  if (removal === SEEDED_REMOVAL.delete) {
    return `${colors.red("-")} Delete ${path} (yours; ${SEEDED_FLAG} ${removal})`;
  }
  if (removal === SEEDED_REMOVAL.keep) {
    return `${colors.dim("=")} Keep ${path} (yours; ${SEEDED_FLAG} ${removal})`;
  }
  return `${colors.yellow("?")} Keep ${path} (yours, unless you choose to delete it)`;
}

function formatPlan(input: PlanInput): string {
  const { target, applied, cwd, seeded, removal } = input;
  const lines = [
    `Target:  ${colors.cyan(target.id)} ${colors.dim(`v${applied}`)}`,
    `Cwd:     ${colors.dim(cwd)}`,
    "",
    `${colors.red("-")} Delete files written by ${target.id}`,
    `${colors.red("-")} Uninstall packages added by ${target.id}`,
    `${colors.red("-")} Comment out env vars added by ${target.id}`,
    `${colors.red("-")} Drop ${target.id} from ${MANIFEST_PATH}`,
  ];
  for (const path of seeded.deletable) lines.push(seededLine(path, removal));
  for (const path of seeded.kept) {
    lines.push(
      `${colors.dim("=")} Keep ${path} (yours; anbase never deletes it)`,
    );
  }
  return lines.join("\n");
}

/** The intro and the plan note, as `remove` prints them before it asks. */
export function printPlan(input: PlanInput): void {
  prompts.intro(colors.bgRed(colors.white(` ${cliLine(CLI_COMMAND.remove)} `)));
  prompts.note(formatPlan(input), "Plan");
}
