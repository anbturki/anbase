import {
  findDependents,
  MANIFEST_PATH,
  type Manifest,
  type Module,
  ownershipPolicyOf,
  readManifest,
  type SeededPaths,
} from "@anbase/scaffold";
import { AnswerError } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { toCliError } from "../contract/error-map";
import { cliLine, ERROR_LABEL, flagSpelling } from "../contract/spelling";
import { CONFIG_FILE, listModules, projectUpgradeConfig } from "../discovery";
import { checkModuleRenders, RenderRefusedError } from "../render-check";
import { printedFailure, printLabelled } from "../results/command-io";
import { notAProjectFailure } from "../results/json-io";
import { type ProjectUpgradeConfig, UpgradeFilesError } from "../upgrade-files";
import { VALUE_FLAG } from "./flags";

const NOT_LOADED_DETAILS = [
  `Re-install the module package and register it (\`${cliLine(CLI_COMMAND.add, "<package>")}\`, or restore ${CONFIG_FILE}) before removing,`,
  `or remove the entry manually from ${MANIFEST_PATH} and clean up files yourself.`,
];
const NO_REVERT_DETAILS = [
  "Remove its files, deps, and env vars manually, then drop the entry from",
  `${MANIFEST_PATH}.`,
];
const DEPENDENTS_HINT = "Remove those first.";
export const NOTHING_CHANGED = "Nothing was changed.";

/** What `remove` read before it changes anything. */
export interface RemovalPlan {
  cwd: string;
  manifest: Manifest;
  version: string;
  target: Module;
  modules: readonly Module[];
  upgradeConfig: ProjectUpgradeConfig;
}

type Loaded = { plan: RemovalPlan } | { failure: CliError };

function notAppliedFailure(
  io: CommandIo,
  moduleId: string,
  manifest: Manifest,
): CliError {
  const message = `Module "${moduleId}" is not in the manifest; nothing to remove.`;
  const installed = Object.keys(manifest.modules).sort().join(", ");
  const details =
    installed.length > 0 ? [`Currently applied: ${installed}`] : [];
  return printedFailure(
    io,
    { code: CLI_ERROR_CODE.UNKNOWN_MODULE, message, hint: details[0] },
    () => printLabelled(message, details),
  );
}

// Without the definition there is no revert() to run. A third-party module
// loads only from anbase.config.ts, never from the keyword alone.
function notLoadedFailure(io: CommandIo, moduleId: string): CliError {
  const message = `Module "${moduleId}" is in the manifest but its definition isn't loadable.`;
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.MODULE_NOT_LOADED,
      message,
      hint: NOT_LOADED_DETAILS.join(" "),
    },
    () => printLabelled(message, NOT_LOADED_DETAILS),
  );
}

type Definitions =
  | { modules: readonly Module[]; upgradeConfig: ProjectUpgradeConfig }
  | { failure: CliError };

async function loadDefinitions(
  cwd: string,
  io: CommandIo,
): Promise<Definitions> {
  try {
    const modules = await listModules(cwd);
    const upgradeConfig = await projectUpgradeConfig(cwd);
    return { modules, upgradeConfig };
  } catch (err) {
    if (!(err instanceof UpgradeFilesError)) throw err;
    const failure = printedFailure(
      io,
      { code: CLI_ERROR_CODE.INVALID_CONFIG, message: err.message, cause: err },
      () => printLabelled(err.message, []),
    );
    return { failure };
  }
}

export async function loadRemoval(
  moduleId: string,
  cwd: string,
  io: CommandIo,
): Promise<Loaded> {
  const manifest = await readManifest(cwd);
  if (!manifest) return { failure: notAProjectFailure(io, cwd) };
  const applied = manifest.modules[moduleId];
  if (!applied) return { failure: notAppliedFailure(io, moduleId, manifest) };

  const definitions = await loadDefinitions(cwd, io);
  if ("failure" in definitions) return definitions;
  const { modules, upgradeConfig } = definitions;
  const target = modules.find((m) => m.id === moduleId);
  if (!target) return { failure: notLoadedFailure(io, moduleId) };
  const version = applied.version;
  return { plan: { cwd, manifest, version, target, modules, upgradeConfig } };
}

/**
 * Applied modules whose `requires` names the target. Only dependents whose
 * definitions are loadable are seen; missing third-party ones are ignored,
 * as on the add path.
 */
export function dependentsOf(plan: RemovalPlan): string[] {
  const appliedDefs: Array<{ id: string; requires?: readonly string[] }> = [];
  for (const id of Object.keys(plan.manifest.modules)) {
    const def = plan.modules.find((m) => m.id === id);
    if (def) appliedDefs.push({ id: def.id, requires: def.requires });
  }
  return findDependents(plan.target.id, appliedDefs);
}

export function dependentsFailure(
  io: CommandIo,
  targetId: string,
  dependents: readonly string[],
): CliError {
  const message = `Cannot remove "${targetId}" - other applied modules require it:`;
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.MODULE_NOT_REMOVABLE,
      message: `${message} ${dependents.join(", ")}.`,
      hint: DEPENDENTS_HINT,
    },
    () => {
      console.error(colors.red(ERROR_LABEL), message);
      for (const d of dependents) console.error(`         ${colors.cyan(d)}`);
      console.error(`       ${DEPENDENTS_HINT}`);
    },
  );
}

// Another module's check refusing the state after the removal is not a bad
// recorded answer: the project either changes that module's answer or
// removes that module first.
function refusingObserver(err: AnswerError, target: string): string | null {
  if (!(err instanceof RenderRefusedError)) return null;
  return err.moduleId === target ? null : err.moduleId;
}

function refusalMessage(err: AnswerError, target: string): string {
  if (refusingObserver(err, target) !== null) return err.message;
  return `${MANIFEST_PATH}: ${err.message}`;
}

function refusalFix(err: AnswerError, target: string): string {
  const observer = refusingObserver(err, target);
  if (observer === null) return "Fix the recorded answer, then re-run.";
  const upgrade = cliLine(
    CLI_COMMAND.upgrade,
    observer,
    flagSpelling(VALUE_FLAG.answer),
    `${observer}.<key>=<value>`,
    flagSpelling(BOOLEAN_FLAG.apply),
  );
  return `Change the ${observer} answer the error names (${upgrade}), or remove ${observer} first (${cliLine(CLI_COMMAND.remove, observer)}), then re-run.`;
}

function noRevertFailure(io: CommandIo, target: Module): CliError {
  const message = `Module "${target.id}" does not implement revert() and cannot be removed automatically.`;
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.MODULE_NOT_REMOVABLE,
      message,
      hint: NO_REVERT_DETAILS.join(" "),
    },
    () => printLabelled(message, NO_REVERT_DETAILS),
  );
}

/** Why the module cannot be removed as the project stands; `undefined` when it can. */
export async function removalRefusal(
  plan: RemovalPlan,
  io: CommandIo,
): Promise<CliError | undefined> {
  const { target } = plan;
  if (!target.revert) return noRevertFailure(io, target);
  try {
    await checkModuleRenders({
      cwd: plan.cwd,
      manifest: plan.manifest,
      modules: plan.modules,
      removing: target.id,
      files: plan.upgradeConfig.files,
      fileDefaults: plan.upgradeConfig.defaults,
    });
  } catch (err) {
    if (!(err instanceof AnswerError)) throw err;
    const message = refusalMessage(err, target.id);
    const fix = `${refusalFix(err, target.id)} ${NOTHING_CHANGED}`;
    return printedFailure(
      io,
      { code: toCliError(err).code, message, hint: fix, cause: err },
      () => printLabelled(message, [fix]),
    );
  }
  return undefined;
}

type SeededFound = { seeded: SeededPaths } | { failure: CliError };

export async function findSeeded(
  plan: RemovalPlan,
  io: CommandIo,
): Promise<SeededFound> {
  try {
    const seeded = await ownershipPolicyOf(plan.manifest).seededPaths({
      cwd: plan.cwd,
      manifest: plan.manifest,
      moduleId: plan.target.id,
      modules: plan.modules,
      files: plan.upgradeConfig.files,
      fileDefaults: plan.upgradeConfig.defaults,
    });
    return { seeded };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const message = `Could not find ${plan.target.id}'s seeded files, so removing it could delete your code: ${reason}`;
    const failure = printedFailure(
      io,
      {
        code: CLI_ERROR_CODE.INTERNAL,
        message,
        hint: NOTHING_CHANGED,
        cause: err,
      },
      () => printLabelled(message, [NOTHING_CHANGED]),
    );
    return { failure };
  }
}
