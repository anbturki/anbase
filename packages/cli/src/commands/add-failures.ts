import {
  type Module,
  ModuleApplyError,
  ModuleHookError,
  type PendingBump,
  prompts,
  type UpgradeExec,
} from "@anbase/scaffold";
import { AnswerError } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { installLine, runRangeBumps } from "../bumps";
import { colors } from "../colors";
import type { CliError, CliNextStep } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { errorCodeOf } from "../contract/error-map";
import { cliErrorHint } from "../contract/hints";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  CONFIG_FILE,
  MODULE_KEYWORD,
  type ModuleCandidate,
} from "../discovery";
import { printable } from "../printable";
import {
  REGISTRATION,
  registerModulePackage,
  registrationLine,
} from "../register-module";
import { printedFailure } from "../results/command-io";
import { labelledFailure } from "../results/json-io";
import type { ManifestConflict } from "./add-closure";
import type { ThirdPartyTarget } from "./add-third-party";
import { DEPENDENCY_FLAG, type OverrideProblem } from "./dependency-overrides";

/** The positional the add usage names. */
export const MODULE_ID_ARGUMENT = "module-id";

const YES = flagSpelling(BOOLEAN_FLAG.yes);
const FORCE = flagSpelling(BOOLEAN_FLAG.force);
const AFTER_FIX = "after fixing the cause";

function listStep(cwd: string): CliNextStep {
  return nextStepIn(cwd, {
    command: cliLine(CLI_COMMAND.list),
    when: "to list the module ids",
  });
}

/** `anbase add <id>`, as a person types it. */
function addLine(...args: readonly string[]): string {
  return cliLine(CLI_COMMAND.add, ...args);
}

function moduleApplyFailure(
  err: ModuleApplyError,
  target: Module,
  io: CommandIo,
  cwd: string,
): CliError {
  const appliedPrefix = err.appliedThisRun.length
    ? `Applied: ${err.appliedThisRun.join(", ")}.\n`
    : "";
  const recovery = `Manifest saved with completed modules. Re-run \`${addLine(target.id)}\` after fixing the issue.`;
  const code = errorCodeOf(err);
  return printedFailure(
    io,
    {
      code,
      message: `${appliedPrefix}${err.message}`,
      hint: cliErrorHint(code) ?? recovery,
      next: [
        nextStepIn(cwd, { command: addLine(target.id, YES), when: AFTER_FIX }),
      ],
      cause: err,
    },
    () =>
      prompts.outro(
        colors.red(`${appliedPrefix}${err.message}\n  ${recovery}`),
      ),
  );
}

function hookRecovery(err: ModuleHookError): string {
  const redo = addLine(err.observerId, FORCE);
  if (!(err.cause instanceof AnswerError)) {
    return `Fix the cause, then run \`${redo}\` to redo that wiring.`;
  }
  return `Change the answer the error names, which redoes that wiring too: \`${redo} --answer ${err.observerId}.<key>=<value>\` for one of ${err.observerId}'s, else \`${addLine("<module>", FORCE)} --answer <module>.<key>=<value>\` for the module that records it.`;
}

function moduleHookFailure(
  err: ModuleHookError,
  io: CommandIo,
  cwd: string,
): CliError {
  const recovery = `${err.siblingId} is applied and recorded; ${err.observerId} did not finish wiring it. ${hookRecovery(err)}`;
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.MODULE_HOOK_FAILED,
      message: err.message,
      hint: recovery,
      next: [
        nextStepIn(cwd, {
          command: addLine(err.observerId, FORCE, YES),
          when: AFTER_FIX,
        }),
      ],
      cause: err,
    },
    () => prompts.outro(colors.red(`${err.message}\n  ${recovery}`)),
  );
}

/** A module apply or sibling hook that failed partway, reported as the human output always did. */
export function applyFailure(
  err: unknown,
  target: Module,
  io: CommandIo,
  cwd: string,
): CliError | undefined {
  if (err instanceof ModuleApplyError) {
    return moduleApplyFailure(err, target, io, cwd);
  }
  if (err instanceof ModuleHookError) return moduleHookFailure(err, io, cwd);
  return undefined;
}

export function conflictFailure(
  conflicts: readonly ManifestConflict[],
  io: CommandIo,
): CliError {
  const lines = conflicts.map((c) => {
    const subject =
      c.direction === "adding-declares" ? c.adding : c.conflictsWith;
    const other =
      c.direction === "adding-declares" ? c.conflictsWith : c.adding;
    return `"${subject}" declares conflict with "${other}"`;
  });
  const remove = `Run \`${cliLine(CLI_COMMAND.remove, "<module-id>")}\` on the conflicting module first, then retry.`;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.MODULE_CONFLICT,
      message: "Module conflicts with already-applied modules:",
      hint: `${lines.join("; ")}. ${remove}`,
    },
    [...lines, remove],
  );
}

export interface UnknownModule {
  moduleId: string;
  loaded: readonly Module[];
  unregistered: readonly ModuleCandidate[];
  cwd: string;
}

export function unknownModuleFailure(
  { moduleId, loaded, unregistered, cwd }: UnknownModule,
  io: CommandIo,
): CliError {
  const available = loaded
    .map((m) => m.id)
    .sort()
    .join(", ");
  const names = unregistered.map((c) => printable(c.name)).join(", ");
  const addPackage = addLine("<package>");
  const register = unregistered.length
    ? `Installed third-party modules, not registered: ${names}. Run \`${addPackage}\` to review and register one.`
    : `A third-party module is a package with the "${MODULE_KEYWORD}" keyword: install it, then run \`${addPackage}\`.`;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.UNKNOWN_MODULE,
      message: `Unknown module: ${moduleId}`,
      param: `<${MODULE_ID_ARGUMENT}>`,
      hint: register,
      next: [listStep(cwd)],
    },
    [`Available: ${available}`, register],
  );
}

/** Records the package in `anbase.config.ts`; the failure when the user has to do it by hand. */
export async function registrationFailure(
  cwd: string,
  thirdParty: ThirdPartyTarget,
  io: CommandIo,
): Promise<CliError | undefined> {
  const result = await registerModulePackage(cwd, thirdParty.packageName);
  if (result !== REGISTRATION.manual) {
    console.log(
      colors.green(result),
      `${CONFIG_FILE}: registered ${thirdParty.packageName}`,
    );
    return undefined;
  }
  const message = `Could not edit ${CONFIG_FILE} safely (it needs exactly one \`modules: [\`). Nothing was written or applied.`;
  const fix = `Add the package by hand, ${registrationLine(thirdParty.packageName)}, then re-run \`${addLine(thirdParty.packageName)}\`.`;
  return printedFailure(
    io,
    { code: CLI_ERROR_CODE.INVALID_CONFIG, message, hint: fix },
    () => prompts.outro(colors.red(`${message}\n  ${fix}`)),
  );
}

/** Runs the bumps still needed after the apply; the failure, with the commands to run by hand, when one fails. */
export async function runBumps(
  cwd: string,
  bumps: readonly PendingBump[],
  execute: UpgradeExec,
  io: CommandIo,
): Promise<CliError | undefined> {
  const { installs, failure } = await runRangeBumps(cwd, bumps, execute);
  if (!failure) return undefined;
  const commands = installs.map(installLine);
  const recovery = "Every module is applied; raise the ranges by hand:";
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: failure.message,
      hint: `${recovery}\n${commands.join("\n")}`,
      cause: failure,
    },
    () =>
      prompts.outro(
        colors.red(`${failure.message}\n  ${recovery}\n${commands.join("\n")}`),
      ),
  );
}

/** `--dependency` named a package the run does not install, or no usable range: nothing is written. */
export function dependencyFailure(
  io: CommandIo,
  problem: OverrideProblem,
): CliError {
  const hint = `${problem.hint} ${FORCE} re-applies a module the project already has.`;
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: problem.message,
      param: DEPENDENCY_FLAG,
      hint,
    },
    () =>
      prompts.outro(
        colors.red(`${problem.message}\n  ${hint} Nothing was applied.`),
      ),
  );
}
