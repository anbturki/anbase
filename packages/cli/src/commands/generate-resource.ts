import {
  CANCELLED_MESSAGE,
  type Ctx,
  createCtx,
  type exec,
  type Manifest,
  prompts,
  readManifest,
  type WrittenFormatter,
} from "@anbase/scaffold";
import { AnswerError } from "../answers";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND, GENERATE_TARGET } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { confirmedByYes, YES_FLAG } from "../contract/prompt-mode";
import { cliLine } from "../contract/spelling";
import { copiedFormatter } from "../formatter";
import {
  parseResourceAnswers,
  RESOURCE_ANSWER_KEYS,
} from "../generators/resource/answers";
import {
  applyResource,
  existingTargets,
  ResourceApplyError,
} from "../generators/resource/apply";
import { CAMEL_NAME } from "../generators/resource/names";
import {
  planResource,
  RESOURCE_PREREQUISITES,
  type ResourcePlan,
  ResourcePlanError,
} from "../generators/resource/plan";
import {
  type ResolvedResource,
  resolveResource,
} from "../generators/resource/resolve";
import { IdentifierTooLongError } from "../generators/resource/templates/table";
import { BACKEND_DIR, DB_DIR } from "../modules/paths";
import { ctxStreams, printedFailure } from "../results/command-io";
import type { ResourceGenerateData } from "../results/generate";
import {
  formattedPaths,
  printResourcePlan,
  resourceNextSteps,
  resourcePlanData,
} from "../results/generate-resource";
import {
  failureFrom,
  labelledFailure,
  notAProjectFailure,
} from "../results/json-io";

export interface GenerateResourceOptions {
  readonly name: string;
  readonly answers: readonly string[];
  readonly dryRun: boolean;
  readonly yes: boolean;
  readonly cwd: string;
  readonly detail?: string;
  /** Runs the installs; injected for tests. */
  readonly exec?: typeof exec;
  /** Formats the written files; injected for tests, biome over them otherwise. */
  readonly format?: WrittenFormatter;
}

type Outcome = CommandOutcome<ResourceGenerateData>;

const NAME_ARGUMENT = "<name>";
const RESOURCE_TARGET = GENERATE_TARGET.resource;

function usageLine(name: string): string {
  return cliLine(CLI_COMMAND.generate, RESOURCE_TARGET, name);
}

function invalidName(io: CommandIo, name: string): CliError {
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `A resource name is camelCase and singular (a lowercase letter, then letters and digits, at most 40), not "${name}".`,
    param: NAME_ARGUMENT,
  });
}

function missingModules(
  io: CommandIo,
  manifest: Manifest,
  cwd: string,
): CliError | undefined {
  const missing = RESOURCE_PREREQUISITES.filter(
    (id) => manifest.modules[id] === undefined,
  );
  if (!missing.length) return undefined;
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.MISSING_DEPENDENCY,
    message: `A resource's table lives in ${DB_DIR} and its routes in ${BACKEND_DIR}, so it needs these modules: ${missing.join(", ")}.`,
    hint: "Add the missing modules, then re-run.",
    next: missing.map((id) =>
      nextStepIn(cwd, {
        command: cliLine(CLI_COMMAND.add, id, YES_FLAG),
        when: `to add ${id}`,
      }),
    ),
  });
}

/** A name, table or path another recorded resource already has. */
function recordedConflict(
  manifest: Manifest,
  resource: ResolvedResource,
): string | undefined {
  const recorded = Object.entries(manifest.resources ?? {});
  if (manifest.resources?.[resource.name] !== undefined) {
    return `The project already has a resource named ${resource.name}`;
  }
  for (const [name, entry] of recorded) {
    const answers = entry.answers;
    if (answers[RESOURCE_ANSWER_KEYS.plural] === resource.answers.plural) {
      return `The resource ${name} already uses the plural ${resource.answers.plural}`;
    }
    if (answers[RESOURCE_ANSWER_KEYS.path] === resource.answers.path) {
      return `The resource ${name} is already served at ${resource.answers.path}`;
    }
  }
  return undefined;
}

function exists(io: CommandIo, message: string): CliError {
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.RESOURCE_EXISTS,
    message: `${message}. Nothing was written.`,
    hint: "Pick another name (or plural and path), or change the existing resource's files by hand.",
  });
}

function planFailure(io: CommandIo, error: ResourcePlanError): CliError {
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.RENDER_REFUSED,
    message: `${error.message} Nothing was written.`,
    hint: error.hint,
  });
}

async function confirm(
  opts: GenerateResourceOptions,
  plan: ResourcePlan,
  io: CommandIo,
): Promise<boolean> {
  if (opts.dryRun || opts.yes) return true;
  if (!io.json) printResourcePlan(plan, true);
  return await prompts.confirm({
    message: "Generate?",
    initialValue: true,
    ...confirmedByYes(`${usageLine(opts.name)} ${YES_FLAG}`, opts.cwd),
  });
}

function resolved(
  io: CommandIo,
  opts: GenerateResourceOptions,
  manifest: Manifest,
): ResolvedResource | CliError {
  try {
    const passed = parseResourceAnswers(opts.answers, manifest);
    return resolveResource(opts.name, passed);
  } catch (error) {
    if (!(error instanceof AnswerError)) throw error;
    return failureFrom(io, error);
  }
}

async function planned(
  io: CommandIo,
  ctx: Ctx,
  resource: ResolvedResource,
): Promise<ResourcePlan | CliError> {
  try {
    return await planResource(ctx, resource);
  } catch (error) {
    if (error instanceof ResourcePlanError) return planFailure(io, error);
    if (error instanceof IdentifierTooLongError) {
      return labelledFailure(io, {
        code: CLI_ERROR_CODE.INVALID_ANSWER,
        message: error.message,
      });
    }
    throw error;
  }
}

/** `anbase generate resource <name>`: plan, refuse on any conflict, then write it all or nothing. */
export async function generateResourceOutcome(
  opts: GenerateResourceOptions,
  io: CommandIo,
): Promise<Outcome> {
  const data: ResourceGenerateData = { resource: opts.name };
  if (!CAMEL_NAME.test(opts.name))
    return { data, failure: invalidName(io, opts.name) };
  const manifest = await readManifest(opts.cwd);
  if (manifest === null)
    return { data, failure: notAProjectFailure(io, opts.cwd) };
  const missing = missingModules(io, manifest, opts.cwd);
  if (missing !== undefined) return { data, failure: missing };
  const resource = resolved(io, opts, manifest);
  if (!("answers" in resource)) return { data, failure: resource };
  const conflict = recordedConflict(manifest, resource);
  if (conflict !== undefined) return { data, failure: exists(io, conflict) };
  const streams = ctxStreams(io);
  const ctx = await createCtx({
    cwd: opts.cwd,
    scope: manifest.scope,
    appName: manifest.appName,
    preset: manifest.preset,
    manifest,
    ...streams,
    exec: opts.exec ?? streams.exec,
  });
  const plan = await planned(io, ctx, resource);
  if (!("files" in plan)) return { data, failure: plan };
  const planOut = resourcePlanData(plan, opts.detail);
  const existing = await existingTargets(ctx, plan);
  if (existing.length) {
    const failure = exists(
      io,
      `These files already exist: ${existing.join(", ")}`,
    );
    return { data: { ...planOut, existing }, failure };
  }
  if (opts.dryRun) {
    if (!io.json) printResourcePlan(plan, true);
    return { data: { ...planOut, dryRun: true } };
  }
  if (!(await confirm(opts, plan, io))) {
    const failure = printedFailure(
      io,
      { code: CLI_ERROR_CODE.DECLINED, message: CANCELLED_MESSAGE },
      () => prompts.outro(colors.yellow(CANCELLED_MESSAGE)),
    );
    return { data: planOut, failure };
  }
  try {
    await applyResource(ctx, plan);
    const format = opts.format ?? copiedFormatter(streams.exec);
    await format(opts.cwd, formattedPaths(plan));
  } catch (error) {
    if (!(error instanceof ResourceApplyError)) throw error;
    const failure = failureFrom(io, error.cause ?? error, [
      "Nothing was written: the files this run created are deleted and the barrels put back.",
    ]);
    return { data: planOut, failure };
  }
  if (!io.json) printResourcePlan(plan, false);
  const next = resourceNextSteps(opts.cwd, plan);
  return { data: { ...planOut, next, applied: true } };
}
