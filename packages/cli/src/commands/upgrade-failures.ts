import {
  bumpInstalls,
  DroppedDeleteError,
  ExecError,
  FloorUnmetError,
  type PatchedFile,
  UPGRADE_STATUS,
  UpgradeHookError,
  type UpgradePlan,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { installLine } from "../bumps";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { cliErrorHint } from "../contract/hints";
import { cliLine, ERROR_LABEL, flagSpelling } from "../contract/spelling";
import { printedFailure } from "../results/command-io";
import { failureFrom, labelledFailure } from "../results/json-io";
import { VALUE_FLAG } from "./flags";
import type { UpgradeOptions } from "./upgrade";
import { printDroppedFailure } from "./upgrade-dropped";
import { printBlocked } from "./upgrade-report";

const APPLY_AGAIN = cliLine(
  CLI_COMMAND.upgrade,
  flagSpelling(BOOLEAN_FLAG.apply),
);
const ADOPT = flagSpelling(VALUE_FLAG.adopt);

/** The positionals the upgrade usage names; an error's `param` for one not applied. */
const MODULE_IDS_ARGUMENT = "<module-id>";

export function unknownModulesFailure(
  io: CommandIo,
  unknown: readonly string[],
): CliError {
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.UNKNOWN_MODULE,
    message: `Not applied in this project: ${unknown.join(", ")}`,
    param: MODULE_IDS_ARGUMENT,
  });
}

/** Conflicts `--apply` wrote inline, which the project resolves before the next upgrade. */
export function conflictedFailure(
  io: CommandIo,
  plan: UpgradePlan,
): CliError | undefined {
  const conflicted = plan.files.filter(
    (f) => f.status === UPGRADE_STATUS.conflict,
  );
  if (!conflicted.length) return undefined;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.UPGRADE_CONFLICTED,
      message: `Conflicts written inline in ${conflicted.length} file(s); resolve them, then re-run \`${cliLine(CLI_COMMAND.upgrade)}\`:`,
      hint: cliErrorHint(CLI_ERROR_CODE.UPGRADE_CONFLICTED),
    },
    conflicted.map((file) => file.path),
  );
}

/** `--adopt`, `--keep` and `--take` targets the plan could not use. */
export function refusedTargets(
  plan: UpgradePlan,
  unanswered: readonly AnswerableModule[],
  opts: UpgradeOptions,
  io: CommandIo,
): CliError | undefined {
  if (plan.unmatchedAdopt.length > 0) {
    return labelledFailure(io, {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: `${ADOPT} names no drifted file: ${plan.unmatchedAdopt.join(", ")}`,
      param: ADOPT,
    });
  }

  const [firstUnmatched] = plan.unmatchedResolutions;
  if (firstUnmatched !== undefined) {
    const named = plan.unmatchedResolutions.map(
      (target) => `${flagSpelling(target.resolution)} ${target.raw}`,
    );
    return labelledFailure(io, {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: `These name no conflict in a patched file (or, for <path>:<key>, no change to that key): ${named.join(", ")}`,
      param: flagSpelling(firstUnmatched.resolution),
    });
  }

  const unansweredIds = new Set(unanswered.map((m) => m.id));
  const guessedAdopts = plan.files.filter(
    (f) => f.adopted && unansweredIds.has(f.module),
  );
  if (!guessedAdopts.length || opts.assumeDefaults) return undefined;
  const assume = `Pass ${flagSpelling(VALUE_FLAG.answer)} <module>.<key>=<value> for the owning module, or ${flagSpelling(BOOLEAN_FLAG.assumeDefaults)} to adopt the default render.`;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: `Refusing ${ADOPT}: these files would be rendered from defaults, not the project's answers:`,
      param: ADOPT,
      hint: assume,
    },
    [...guessedAdopts.map((file) => `${file.path} (${file.module})`), assume],
  );
}

export function blockedFailure(
  blocked: readonly PatchedFile[],
  io: CommandIo,
  dryRunLine: string | undefined,
): CliError {
  const paths = blocked.map((file) => file.path);
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.UPGRADE_BLOCKED,
      message: `These patched files have changes that cannot be applied safely, so --apply writes nothing: ${paths.join(", ")}`,
      param: flagSpelling(VALUE_FLAG.take),
      hint: cliErrorHint(CLI_ERROR_CODE.UPGRADE_BLOCKED),
    },
    () => {
      printBlocked(blocked);
      if (dryRunLine !== undefined) console.log(colors.dim(dryRunLine));
    },
  );
}

/** A failure partway through `--apply`, with what to run by hand, as the human output always said. */
export function applyFailure(
  err: unknown,
  plan: UpgradePlan,
  skipBumps: boolean,
  io: CommandIo,
): CliError | undefined {
  if (err instanceof DroppedDeleteError) {
    return printedFailure(
      io,
      {
        code: CLI_ERROR_CODE.DROPPED_DELETE_FAILED,
        message: err.message,
        cause: err,
      },
      () => printDroppedFailure(err),
    );
  }
  if (err instanceof FloorUnmetError) {
    return failureFrom(io, err, [
      `Every file is written and the manifest recorded; raise each range to its floor, then re-run \`${APPLY_AGAIN}\` for the after-apply steps.`,
    ]);
  }
  if (err instanceof UpgradeHookError) {
    return failureFrom(io, err, [
      `Every file is written and the answers recorded; fix the cause and re-run \`${APPLY_AGAIN}\` to retry.`,
    ]);
  }
  if (!(err instanceof ExecError)) return undefined;
  const bumps = skipBumps ? [] : bumpInstalls(plan.bumps);
  const commands = [...bumps, ...plan.installs].map(installLine);
  const rerun = plan.hooks.some((hook) => hook.steps.length)
    ? [`       Then re-run \`${APPLY_AGAIN}\` for the after-apply steps.`]
    : [];
  const byHand = "Every file is written; run the remaining installs by hand:";
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: err.message,
      hint: `${byHand}\n${commands.join("\n")}`,
      cause: err,
    },
    () => {
      console.error(colors.red(ERROR_LABEL), err.message);
      console.error(`       ${byHand}`);
      for (const line of [...commands, ...rerun]) console.error(line);
    },
  );
}
