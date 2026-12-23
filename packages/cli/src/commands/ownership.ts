import { resolve } from "node:path";
import {
  BASE_DIR,
  type CreateOnceConversion,
  convertToCreateOnce,
  MANIFEST_PATH,
  type Manifest,
  planCreateOnceConversion,
  readManifest,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { BUMP_SCOPE_LABEL } from "../bumps";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import {
  CLI_COMMAND,
  OWNERSHIP_TARGETS,
  type OwnershipTarget,
} from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";
import { commandUsage } from "../flags/command-usage";
import { printable } from "../printable";
import { HUMAN_IO } from "../results/command-io";
import {
  labelledFailure,
  notAProjectFailure,
  withReservedStdout,
} from "../results/json-io";
import { USAGE_PREFIX } from "../results/missing-argument";
import { type OwnershipData, ownershipData } from "../results/ownership";
import { NO_DATA, type NoData } from "../results/plan-parts";

export const OWNERSHIP_COMMAND = CLI_COMMAND.ownership;

const APPLY = flagSpelling(BOOLEAN_FLAG.apply);

export interface OwnershipOptions {
  target: string | undefined;
  apply: boolean;
  cwd: string;
}

function isTarget(value: string | undefined): value is OwnershipTarget {
  return OWNERSHIP_TARGETS.some((target) => target === value);
}

function printConversion(plan: CreateOnceConversion): void {
  const { owned, patched, seeded } = plan.files;
  console.log(
    `Becomes the project's: ${owned} owned, ${patched} patched and ${seeded} seeded file(s); anbase stops tracking them.`,
  );
  console.log(`Deletes ${BASE_DIR}/ (${plan.bases} stored file(s)).`);
  console.log(
    `Keeps every module, its version and answers, the scope and the pins in ${MANIFEST_PATH}.`,
  );
  console.log(
    colors.dim(
      `Afterwards \`${cliLine(CLI_COMMAND.upgrade)}\` merges no template: it records module versions, raises ${BUMP_SCOPE_LABEL} ranges and lists changes to make by hand. No project file changes now.`,
    ),
  );
}

export type OwnershipResult = OwnershipData | NoData;

export async function ownershipCommand(
  opts: OwnershipOptions,
  io: CommandIo = HUMAN_IO,
): Promise<CommandOutcome<OwnershipResult>> {
  return await withReservedStdout(io, () => runOwnership(opts, io));
}

function unknownTarget(io: CommandIo, given: string, cwd: string): CliError {
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.UNKNOWN_COMMAND,
      message: `Unknown ownership mode: ${printable(given)}. A project converts to ${OWNERSHIP_TARGETS.join(", ")}.`,
      next: OWNERSHIP_TARGETS.map((target) =>
        nextStepIn(cwd, {
          command: cliLine(CLI_COMMAND.ownership, target),
          when: `to preview converting to ${target}`,
        }),
      ),
    },
    [`${USAGE_PREFIX}${commandUsage(CLI_COMMAND.ownership)}`],
  );
}

function conflictedFailure(
  io: CommandIo,
  conflicted: readonly string[],
): CliError {
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.MERGE_FAILED,
      message: `These files still hold conflict markers from \`${cliLine(CLI_COMMAND.upgrade)}\`; resolve them first:`,
      hint: "Resolve the inline conflict markers in the files listed in conflicted, then re-run.",
    },
    conflicted,
  );
}

async function convert(
  opts: OwnershipOptions,
  target: OwnershipTarget,
  project: { cwd: string; manifest: Manifest; plan: CreateOnceConversion },
  io: CommandIo,
): Promise<CommandOutcome<OwnershipResult>> {
  const { cwd, manifest, plan } = project;
  if (!io.json) printConversion(plan);
  if (!opts.apply) {
    if (!io.json) {
      console.log(
        colors.dim(
          `Dry run: nothing written. Take pending template fixes first with \`${cliLine(CLI_COMMAND.upgrade, APPLY)}\`, then re-run with ${APPLY}.`,
        ),
      );
    }
    return { data: ownershipData(target, plan, false) };
  }
  await convertToCreateOnce(cwd, manifest);
  if (!io.json) {
    console.log(
      colors.green("Done."),
      "Commit the manifest and the deleted base.",
    );
  }
  return { data: ownershipData(target, plan, true) };
}

async function runOwnership(
  opts: OwnershipOptions,
  io: CommandIo,
): Promise<CommandOutcome<OwnershipResult>> {
  if (!isTarget(opts.target)) {
    const failure = unknownTarget(io, opts.target ?? "(none)", opts.cwd);
    return { data: NO_DATA, failure };
  }
  const target = opts.target;
  const cwd = resolve(opts.cwd);
  const manifest = await readManifest(cwd);
  if (!manifest) {
    return { data: NO_DATA, failure: notAProjectFailure(io, cwd, []) };
  }
  const plan = await planCreateOnceConversion(cwd, manifest);
  if (plan.done) {
    if (!io.json) {
      console.log(
        colors.yellow("noop"),
        "This project is already create-once.",
      );
    }
    return { data: ownershipData(target, plan, false) };
  }
  if (plan.conflicted.length) {
    const failure = conflictedFailure(io, plan.conflicted);
    return { data: ownershipData(target, plan, false), failure };
  }
  return await convert(opts, target, { cwd, manifest, plan }, io);
}
