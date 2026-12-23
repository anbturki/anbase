import {
  ConflictError,
  CycleError,
  DroppedDeleteError,
  ExecError,
  FileConflictError,
  FloorUnmetError,
  InputRequiredError,
  InvalidPackageNameError,
  InvalidScopeError,
  InvalidWarningCodeError,
  KeyEditError,
  ManifestShapeError,
  ManifestVersionError,
  MergeError,
  MissingDependencyError,
  ModuleApplyError,
  ModuleChangeShapeError,
  ModuleFloorShapeError,
  ModuleHookError,
  ModuleNotRemovableError,
  ModuleObservesMissingError,
  ModuleRevertError,
  PackageAlreadyExistsError,
  PathOutsideProjectError,
  PromptCancelledError,
  RenderMissingModuleError,
  ResolutionTargetError,
  SeedConflictError,
  UpgradeBlockedError,
  UpgradeHookError,
  UpgradeRefusedError,
} from "@anbase/scaffold";
import { AnswerError } from "../answers";
import { PinError } from "../bumps";
import {
  EjectCommandError,
  EjectError,
  EjectInputError,
  EjectRollbackError,
  ReleaseTagMissingError,
} from "../eject/errors";
import { ResourceApplyError } from "../generators/resource/apply";
import { FieldSpecError } from "../generators/resource/fields";
import { ResourcePlanError } from "../generators/resource/plan";
import { IdentifierTooLongError } from "../generators/resource/templates/table";
import { AgentFilesUnreachableError } from "../modules/anbase/unreachable-error";
import { AuditDeltaError } from "../modules/audit/sql";
import { AuthGenerateError } from "../modules/auth/auth-cli";
import { AppRoleDeltaError } from "../modules/db/app-role-sql";
import { AppendOnlyDeltaError } from "../modules/db/append-only-refusals";
import { RateLimitTableError } from "../modules/rate-limit/migration";
import { RenderRefusedError } from "../render-check";
import { UpgradeFilesError } from "../upgrade-files";
import {
  CliError,
  type CliErrorInit,
  HUMAN_STYLE,
  type HumanPresentation,
} from "./cli-error";
import { CLI_ERROR_CODE, type CliErrorCode } from "./codes";
import { cliErrorHint } from "./hints";
import { nextStepIn } from "./next-step";

export type ErrorClass = abstract new (...args: never[]) => Error;

/**
 * Every typed error the CLI and the scaffold SDK throw, with its code. A
 * subclass comes before the class it extends, since the first match wins.
 */
export const ERROR_CLASS_CODES: readonly (readonly [
  ErrorClass,
  CliErrorCode,
])[] = [
  [InputRequiredError, CLI_ERROR_CODE.INPUT_REQUIRED],
  [PromptCancelledError, CLI_ERROR_CODE.CANCELLED],
  [RenderRefusedError, CLI_ERROR_CODE.RENDER_REFUSED],
  [AnswerError, CLI_ERROR_CODE.INVALID_ANSWER],
  [PinError, CLI_ERROR_CODE.INVALID_FLAG_VALUE],
  [InvalidScopeError, CLI_ERROR_CODE.INVALID_FLAG_VALUE],
  [ResolutionTargetError, CLI_ERROR_CODE.INVALID_FLAG_VALUE],
  [EjectInputError, CLI_ERROR_CODE.INVALID_FLAG_VALUE],
  [ReleaseTagMissingError, CLI_ERROR_CODE.RELEASE_TAG_MISSING],
  [EjectRollbackError, CLI_ERROR_CODE.EJECT_ROLLBACK_FAILED],
  [EjectCommandError, CLI_ERROR_CODE.COMMAND_FAILED],
  [EjectError, CLI_ERROR_CODE.EJECT_FAILED],
  [AuthGenerateError, CLI_ERROR_CODE.AUTH_GENERATE_FAILED],
  [ExecError, CLI_ERROR_CODE.COMMAND_FAILED],
  [InvalidPackageNameError, CLI_ERROR_CODE.INVALID_PACKAGE_NAME],
  [PackageAlreadyExistsError, CLI_ERROR_CODE.PACKAGE_EXISTS],
  [FieldSpecError, CLI_ERROR_CODE.INVALID_ANSWER],
  [IdentifierTooLongError, CLI_ERROR_CODE.INVALID_ANSWER],
  [ResourcePlanError, CLI_ERROR_CODE.RENDER_REFUSED],
  [ResourceApplyError, CLI_ERROR_CODE.WRITE_FAILED],
  [UpgradeFilesError, CLI_ERROR_CODE.INVALID_CONFIG],
  [AuditDeltaError, CLI_ERROR_CODE.MIGRATION_REFUSED],
  [AppRoleDeltaError, CLI_ERROR_CODE.MIGRATION_REFUSED],
  [AppendOnlyDeltaError, CLI_ERROR_CODE.MIGRATION_REFUSED],
  [RateLimitTableError, CLI_ERROR_CODE.MIGRATION_REFUSED],
  [SeedConflictError, CLI_ERROR_CODE.SEED_CONFLICT],
  [UpgradeBlockedError, CLI_ERROR_CODE.UPGRADE_BLOCKED],
  [UpgradeRefusedError, CLI_ERROR_CODE.UPGRADE_REFUSED],
  [UpgradeHookError, CLI_ERROR_CODE.UPGRADE_HOOK_FAILED],
  [DroppedDeleteError, CLI_ERROR_CODE.DROPPED_DELETE_FAILED],
  [FloorUnmetError, CLI_ERROR_CODE.FLOOR_UNMET],
  [RenderMissingModuleError, CLI_ERROR_CODE.MODULE_NOT_LOADED],
  [ManifestVersionError, CLI_ERROR_CODE.MANIFEST_UNSUPPORTED],
  [ManifestShapeError, CLI_ERROR_CODE.MANIFEST_INVALID],
  [FileConflictError, CLI_ERROR_CODE.FILE_CONFLICT],
  [PathOutsideProjectError, CLI_ERROR_CODE.PATH_OUTSIDE_PROJECT],
  [MergeError, CLI_ERROR_CODE.MERGE_FAILED],
  [KeyEditError, CLI_ERROR_CODE.KEY_EDIT_FAILED],
  [ModuleObservesMissingError, CLI_ERROR_CODE.MODULE_INVALID],
  [ModuleChangeShapeError, CLI_ERROR_CODE.MODULE_INVALID],
  [ModuleFloorShapeError, CLI_ERROR_CODE.MODULE_INVALID],
  [InvalidWarningCodeError, CLI_ERROR_CODE.MODULE_INVALID],
  [CycleError, CLI_ERROR_CODE.MODULE_CYCLE],
  [MissingDependencyError, CLI_ERROR_CODE.MISSING_DEPENDENCY],
  [ConflictError, CLI_ERROR_CODE.MODULE_CONFLICT],
  [ModuleApplyError, CLI_ERROR_CODE.MODULE_APPLY_FAILED],
  [ModuleHookError, CLI_ERROR_CODE.MODULE_HOOK_FAILED],
  [ModuleNotRemovableError, CLI_ERROR_CODE.MODULE_NOT_REMOVABLE],
  [ModuleRevertError, CLI_ERROR_CODE.MODULE_REVERT_FAILED],
  [AgentFilesUnreachableError, CLI_ERROR_CODE.MODULE_REVERT_FAILED],
];

const UNKNOWN_ERROR_CODE: CliErrorCode = CLI_ERROR_CODE.INTERNAL;

/** A module's own defect: its code wins however deep in the cause chain it sits. */
const CHAIN_CODES: readonly (readonly [ErrorClass, CliErrorCode])[] = [
  [InvalidWarningCodeError, CLI_ERROR_CODE.MODULE_INVALID],
];

/**
 * Codes that also win one level inside a module apply or upgrade hook, and
 * no deeper: a failed auth generate inside a failed revert is still a failed
 * revert, since the project is half-reverted.
 */
const APPLY_CODES: readonly (readonly [ErrorClass, CliErrorCode])[] = [
  [AuthGenerateError, CLI_ERROR_CODE.AUTH_GENERATE_FAILED],
];

function codeIn(
  table: readonly (readonly [ErrorClass, CliErrorCode])[],
  err: unknown,
): CliErrorCode | undefined {
  return table.find(([errorClass]) => err instanceof errorClass)?.[1];
}

function chainCodeOf(err: unknown): CliErrorCode | undefined {
  let current = err;
  while (current instanceof Error) {
    const code = codeIn(CHAIN_CODES, current);
    if (code !== undefined) return code;
    current = current.cause;
  }
  return undefined;
}

function applyCodeOf(err: unknown): CliErrorCode | undefined {
  const wrapped =
    err instanceof ModuleApplyError || err instanceof UpgradeHookError;
  if (!wrapped) return undefined;
  return codeIn(APPLY_CODES, err.cause);
}

/** The code a thrown value reports. */
export function errorCodeOf(err: unknown): CliErrorCode {
  return (
    chainCodeOf(err) ??
    applyCodeOf(err) ??
    codeIn(ERROR_CLASS_CODES, err) ??
    UNKNOWN_ERROR_CODE
  );
}

type QuestionDetails = Pick<CliErrorInit, "param" | "missing" | "next">;

/** `next` comes from the usage template the prompt site declared, never from argv. */
function questionDetails(err: unknown): QuestionDetails {
  if (!(err instanceof InputRequiredError) || err.flag === undefined) {
    return {};
  }
  const next =
    err.usage === undefined
      ? undefined
      : [
          nextStepIn(err.cwd, {
            command: err.usage,
            when: "to answer it without a prompt",
          }),
        ];
  return {
    param: err.flag,
    missing: [{ flag: err.flag, choices: err.choices }],
    next,
  };
}

function presentationOf(err: unknown): HumanPresentation | undefined {
  if (err instanceof PromptCancelledError) return { style: HUMAN_STYLE.silent };
  return undefined;
}

/** Any thrown value as a CliError; the message is the one the CLI has always printed. */
export function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err;
  const code = errorCodeOf(err);
  const message = err instanceof Error ? err.message : String(err);
  return new CliError({
    code,
    message,
    hint: cliErrorHint(code),
    ...questionDetails(err),
    human: presentationOf(err),
    cause: err,
  });
}
