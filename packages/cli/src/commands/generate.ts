import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  CANCELLED_MESSAGE,
  type GeneratePackageResult,
  generatePackage,
  InvalidPackageNameError,
  normalizePath,
  PackageAlreadyExistsError,
  prompts,
} from "@anbase/scaffold";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND, GENERATE_TARGET } from "../contract/commands";
import { confirmedByYes, YES_FLAG } from "../contract/prompt-mode";
import { cliLine, flagSpelling } from "../contract/spelling";
import { COMMAND_USAGE } from "../flags/usage";
import { HUMAN_IO, outcomeExit, printedFailure } from "../results/command-io";
import { detailLevelOf } from "../results/detail";
import type { GenerateData, PackageGenerateData } from "../results/generate";
import { execFor, failureFrom, labelledFailure } from "../results/json-io";
import {
  missingArgumentFailure,
  USAGE_PREFIX,
} from "../results/missing-argument";
import { DETAIL_LEVEL, type DetailLevel, VALUE_FLAG } from "./flags";
import { generateResourceOutcome } from "./generate-resource";

export interface GenerateOptions {
  target: string | undefined;
  name: string | undefined;
  description: string | undefined;
  /** `--answer resource.<key>=<value>`, for `generate resource`. */
  answers?: readonly string[];
  dryRun: boolean;
  yes: boolean;
  cwd: string;
  /** Raw `--detail summary|full`; `full` adds each file's body to the --json result. */
  detail?: string;
}

function isAnbaseRepoRoot(cwd: string): boolean {
  const pkgPath = join(cwd, "package.json");
  if (!existsSync(pkgPath) || !existsSync(join(cwd, "packages"))) return false;
  try {
    const parsed: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
    return (
      Boolean(parsed) &&
      typeof parsed === "object" &&
      (parsed as { name?: unknown }).name === "anbase"
    );
  } catch {
    return false;
  }
}

const TARGET_ARGUMENT = "<target>";
const NAME_ARGUMENT = "name";
const PACKAGE_TARGET = GENERATE_TARGET.package;
const PACKAGES_DIR = "packages";
/** The short form the confirm names; the full usage is `COMMAND_USAGE`. */
const GENERATE_USAGE = cliLine(
  CLI_COMMAND.generate,
  PACKAGE_TARGET,
  `<${NAME_ARGUMENT}>`,
);

function generatedData(
  result: GeneratePackageResult,
  repoRoot: string,
  detail: DetailLevel,
): PackageGenerateData {
  const path = (file: string) => normalizePath(relative(repoRoot, file));
  const contents =
    detail === DETAIL_LEVEL.full
      ? result.files.map((file) => ({
          path: path(file.path),
          content: file.content,
        }))
      : undefined;
  return {
    dir: path(result.packageDir),
    files: result.files.map((file) => path(file.path)),
    contents,
  };
}

/** Exit code only, printing as the CLI always did; `main` uses `generateOutcome`. */
export async function generateCommand(opts: GenerateOptions): Promise<number> {
  return outcomeExit(await generateOutcome(opts, HUMAN_IO));
}

function unknownTarget(io: CommandIo, target: string | undefined): CliError {
  const message = `Unknown generate target: ${target ?? "(none)"}`;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message,
      param: TARGET_ARGUMENT,
      missing: [
        { flag: TARGET_ARGUMENT, choices: Object.values(GENERATE_TARGET) },
      ],
    },
    [`${USAGE_PREFIX}${COMMAND_USAGE[CLI_COMMAND.generate]}`],
  );
}

function notRepoRoot(io: CommandIo, cwd: string): CliError {
  const hint = `\`${cliLine(CLI_COMMAND.generate, PACKAGE_TARGET)}\` scaffolds a new @anbase/* package inside the anbase monorepo itself - run it from that repo's root, or pass ${flagSpelling(VALUE_FLAG.cwd)}.`;
  return labelledFailure(
    io,
    {
      code: CLI_ERROR_CODE.NOT_A_PROJECT,
      message: `${cwd} doesn't look like the anbase repo root.`,
      hint,
    },
    [hint],
  );
}

/** `false` when the user declined; `--yes` and `--dry-run` skip the question. */
async function confirmGenerate(
  opts: GenerateOptions,
  name: string,
  io: CommandIo,
): Promise<boolean> {
  if (opts.dryRun || opts.yes) return true;
  const description = opts.description ?? "";
  if (!io.json) {
    prompts.intro(
      colors.bgCyan(
        colors.black(` ${cliLine(CLI_COMMAND.generate, PACKAGE_TARGET)} `),
      ),
    );
    prompts.note(
      `Name:        @anbase/${name}\nDescription: ${description || "(none)"}\nLocation:    ${PACKAGES_DIR}/${name}`,
      "Plan",
    );
  }
  return await prompts.confirm({
    message: "Generate?",
    initialValue: true,
    ...confirmedByYes(`${GENERATE_USAGE} ${YES_FLAG}`, opts.cwd),
  });
}

function declined(io: CommandIo): CliError {
  return printedFailure(
    io,
    { code: CLI_ERROR_CODE.DECLINED, message: CANCELLED_MESSAGE },
    () => prompts.outro(colors.yellow(CANCELLED_MESSAGE)),
  );
}

type Generated = { result: GeneratePackageResult } | { failure: CliError };

async function generate(
  opts: GenerateOptions,
  name: string,
  io: CommandIo,
): Promise<Generated> {
  try {
    const result = await generatePackage({
      name,
      description: opts.description ?? "",
      repoRoot: opts.cwd,
      dryRun: opts.dryRun,
      exec: execFor(io),
    });
    return { result };
  } catch (err) {
    const known =
      err instanceof InvalidPackageNameError ||
      err instanceof PackageAlreadyExistsError;
    if (!known) throw err;
    return { failure: failureFrom(io, err) };
  }
}

function printGenerated(
  opts: GenerateOptions,
  name: string,
  result: GeneratePackageResult,
): void {
  if (!opts.dryRun) {
    console.log(colors.green("Done."), `Generated ${PACKAGES_DIR}/${name}.`);
    return;
  }
  console.log(
    colors.cyan("dry run"),
    `would write ${result.files.length} files:`,
  );
  for (const file of result.files) {
    console.log(`  ${colors.green("+")} ${file.path}`);
  }
}

async function generateResource(
  opts: GenerateOptions,
  io: CommandIo,
): Promise<CommandOutcome<GenerateData>> {
  if (!opts.name) {
    const failure = missingArgumentFailure(io, {
      argument: NAME_ARGUMENT,
      message: "missing resource name",
      usage: COMMAND_USAGE[CLI_COMMAND.generate],
      cwd: opts.cwd,
    });
    return { data: {}, failure };
  }
  return await generateResourceOutcome(
    {
      name: opts.name,
      answers: opts.answers ?? [],
      dryRun: opts.dryRun,
      yes: opts.yes,
      cwd: opts.cwd,
      detail: opts.detail,
    },
    io,
  );
}

export async function generateOutcome(
  opts: GenerateOptions,
  io: CommandIo,
): Promise<CommandOutcome<GenerateData>> {
  const detail = detailLevelOf(opts.detail);
  if (opts.target === GENERATE_TARGET.resource)
    return await generateResource(opts, io);
  if (opts.target !== PACKAGE_TARGET) {
    return { data: {}, failure: unknownTarget(io, opts.target) };
  }
  if (!opts.name) {
    const failure = missingArgumentFailure(io, {
      argument: NAME_ARGUMENT,
      message: "missing package name",
      usage: COMMAND_USAGE[CLI_COMMAND.generate],
      cwd: opts.cwd,
    });
    return { data: {}, failure };
  }
  const name = opts.name;
  if (!isAnbaseRepoRoot(opts.cwd)) {
    return { data: { name }, failure: notRepoRoot(io, opts.cwd) };
  }
  if (!(await confirmGenerate(opts, name, io))) {
    return { data: { name }, failure: declined(io) };
  }
  const generated = await generate(opts, name, io);
  if ("failure" in generated) {
    return { data: { name }, failure: generated.failure };
  }
  const { result } = generated;
  if (!io.json) printGenerated(opts, name, result);
  const data = { name, ...generatedData(result, opts.cwd, detail) };
  if (opts.dryRun) return { data: { ...data, dryRun: true } };
  return { data: { ...data, applied: true } };
}
