import { resolve } from "node:path";
import {
  CANCELLED_MESSAGE,
  createCtx,
  DEFAULT_SEEDED_REMOVAL,
  exec,
  prompts,
  type RecordedCommand,
  revert,
  type SeededPaths,
  type SeededRemoval,
} from "@anbase/scaffold";
import { CLI_VERSION } from "../cli-version";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { confirmedByYes, YES_FLAG } from "../contract/prompt-mode";
import { cliLine } from "../contract/spelling";
import { COMMAND_USAGE } from "../flags/usage";
import {
  ctxStreams,
  HUMAN_IO,
  outcomeExit,
  printedFailure,
} from "../results/command-io";
import { DRY_RUN_OUTRO, DRY_RUN_TITLE } from "../results/dry-run";
import { withReservedStdout } from "../results/json-io";
import { missingArgumentFailure } from "../results/missing-argument";
import { warningData } from "../results/plan-parts";
import {
  formatRemoveDryRun,
  type RemoveData,
  removeCounts,
  removeFiles,
  seededRemovalOf,
  uninstallsOf,
} from "../results/remove";
import { dryRunRemove, REMOVE_SNAPSHOT_SKIPS } from "../results/remove-dry-run";
import { snapshotTree, treeChanges } from "../results/tree-snapshot";
import {
  dependentsFailure,
  dependentsOf,
  findSeeded,
  loadRemoval,
  type RemovalPlan,
  removalRefusal,
} from "./remove-load";
import { askSeededRemoval, printPlan, revertFailure } from "./remove-report";

export interface RemoveOptions {
  moduleId: string | undefined;
  yes: boolean;
  cwd: string;
  /** Lists what the removal would change and uninstall, and changes nothing. */
  dryRun?: boolean;
  /** Raw `--seeded keep|delete`; unset, the seeded files are kept or the prompt asks. */
  seeded?: string;
}

const MODULE_ID_ARGUMENT = "module-id";

/** Each `exec` call, recorded, then run: the applied result lists the uninstalls a revert ran. */
function recordingExec(
  run: typeof exec,
  into: RecordedCommand[],
  cwd: string,
): typeof exec {
  return async (cmd, args, execOpts) => {
    into.push({ cmd, args, cwd: execOpts?.cwd ?? cwd });
    return await run(cmd, args, execOpts);
  };
}

/** Exit code only, printing as the CLI always did; `main` uses `removeOutcome`. */
export async function removeCommand(opts: RemoveOptions): Promise<number> {
  return outcomeExit(await removeOutcome(opts, HUMAN_IO));
}

async function previewRemoval(
  plan: RemovalPlan,
  seeded: SeededPaths,
  removal: SeededRemoval,
  io: CommandIo,
): Promise<RemoveData> {
  const preview = await withReservedStdout(io, () =>
    dryRunRemove({
      cwd: plan.cwd,
      manifest: plan.manifest,
      target: plan.target,
      modules: plan.modules,
      seeded: removal,
      seededPaths: seeded,
      files: plan.upgradeConfig.files,
      fileDefaults: plan.upgradeConfig.defaults,
    }),
  );
  const files = removeFiles(preview.changes, seeded, removal);
  if (!io.json) {
    prompts.note(formatRemoveDryRun(files, preview.uninstalls), DRY_RUN_TITLE);
    prompts.outro(colors.dim(DRY_RUN_OUTRO));
  }
  return {
    module: plan.target.id,
    seeded: removal,
    files,
    uninstalls: [...preview.uninstalls],
    counts: removeCounts(files, preview.uninstalls),
    dryRun: true,
    warnings: warningData(preview.warnings),
  };
}

async function applyRemoval(
  plan: RemovalPlan,
  seeded: SeededPaths,
  removal: SeededRemoval,
  io: CommandIo,
): Promise<CommandOutcome<RemoveData>> {
  const { cwd, manifest, target, upgradeConfig } = plan;
  const streams = ctxStreams(io);
  const commands: RecordedCommand[] = [];
  const ctx = await createCtx({
    cwd,
    scope: manifest.scope,
    appName: manifest.appName,
    preset: manifest.preset,
    cliVersion: CLI_VERSION,
    files: upgradeConfig.files,
    fileDefaults: upgradeConfig.defaults,
    log: streams.log,
    exec: recordingExec(streams.exec ?? exec, commands, cwd),
  });

  const before = await snapshotTree(cwd, REMOVE_SNAPSHOT_SKIPS);
  try {
    await withReservedStdout(io, () =>
      revert(ctx, target, {
        resolveModule: (id) => plan.modules.find((m) => m.id === id),
        seeded: removal,
        seededPaths: seeded,
      }),
    );
  } catch (err) {
    const failure = revertFailure(io, err, target.id, cwd);
    if (failure === undefined) throw err;
    const warnings = warningData(ctx.warnings);
    return { data: { module: target.id, warnings }, failure };
  }

  const after = await snapshotTree(cwd, REMOVE_SNAPSHOT_SKIPS);
  const files = removeFiles(treeChanges(before, after), seeded, removal);
  const uninstalls = uninstallsOf(cwd, commands);
  if (!io.json) {
    prompts.outro(
      `${colors.green("Removed.")} \n  Run \`bun install\` to refresh the lockfile and \`bun run check\` to confirm.`,
    );
  }
  const counts = removeCounts(files, uninstalls);
  const warnings = warningData(ctx.warnings);
  return {
    data: {
      module: target.id,
      seeded: removal,
      files,
      uninstalls,
      counts,
      warnings,
    },
  };
}

type Checked = { seeded: SeededPaths } | { failure: CliError };

/** Whether the module can go: no dependents, a revert, renders that hold, its seeded files found. */
async function checkRemoval(
  plan: RemovalPlan,
  data: RemoveData,
  io: CommandIo,
): Promise<Checked | { outcome: CommandOutcome<RemoveData> }> {
  const dependents = dependentsOf(plan);
  if (dependents.length > 0) {
    const failure = dependentsFailure(io, plan.target.id, dependents);
    return { outcome: { data: { ...data, dependents }, failure } };
  }
  const refusal = await removalRefusal(plan, io);
  if (refusal !== undefined) return { failure: refusal };
  return await findSeeded(plan, io);
}

function missingModuleId(io: CommandIo, cwd: string): CliError {
  return missingArgumentFailure(io, {
    argument: MODULE_ID_ARGUMENT,
    message: "missing module id",
    usage: COMMAND_USAGE[CLI_COMMAND.remove],
    cwd,
  });
}

/** `false` when the user declined; `--yes` and the non-interactive answer skip the question. */
async function confirmRemoval(
  plan: RemovalPlan,
  opts: RemoveOptions,
): Promise<boolean> {
  if (opts.yes) return true;
  return await prompts.confirm({
    message: `Remove "${plan.target.id}"? This deletes its files and uninstalls its packages.`,
    initialValue: false,
    ...confirmedByYes(
      cliLine(CLI_COMMAND.remove, plan.target.id, YES_FLAG),
      plan.cwd,
    ),
  });
}

function declined(io: CommandIo): CliError {
  return printedFailure(
    io,
    { code: CLI_ERROR_CODE.DECLINED, message: CANCELLED_MESSAGE },
    () => prompts.outro(colors.yellow(CANCELLED_MESSAGE)),
  );
}

export async function removeOutcome(
  opts: RemoveOptions,
  io: CommandIo,
): Promise<CommandOutcome<RemoveData>> {
  const chosenRemoval = seededRemovalOf(opts.seeded);
  if (!opts.moduleId)
    return { data: {}, failure: missingModuleId(io, opts.cwd) };
  const data: RemoveData = { module: opts.moduleId };

  const loaded = await loadRemoval(opts.moduleId, resolve(opts.cwd), io);
  if ("failure" in loaded) return { data, failure: loaded.failure };
  const { plan } = loaded;
  const checked = await checkRemoval(plan, data, io);
  if ("outcome" in checked) return checked.outcome;
  if ("failure" in checked) return { data, failure: checked.failure };
  const { seeded } = checked;

  if (!io.json) {
    printPlan({
      target: plan.target,
      applied: plan.version,
      cwd: plan.cwd,
      seeded,
      removal: chosenRemoval,
    });
  }
  if (opts.dryRun) {
    const removal = chosenRemoval ?? DEFAULT_SEEDED_REMOVAL;
    return { data: await previewRemoval(plan, seeded, removal, io) };
  }
  if (!(await confirmRemoval(plan, opts))) {
    return { data, failure: declined(io) };
  }
  const removal =
    chosenRemoval ?? (await askSeededRemoval(seeded.deletable, opts.yes));
  return await applyRemoval(plan, seeded, removal, io);
}
