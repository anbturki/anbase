import type { AnswerableModule, AnswerSpec } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND, GENERATE_TARGET } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import {
  assertJsonOnly,
  pageOf,
  parseFields,
  parseLimit,
  project,
} from "../contract/select";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  listModules,
  listUnregisteredCandidates,
  type ModuleCandidate,
} from "../discovery";
import { closestMatch } from "../flags/suggest";
import {
  RESOURCE_ANSWER_SPECS,
  RESOURCE_GENERATOR_ID,
  RESOURCE_GENERATOR_VERSION,
} from "../generators/resource/answers";
import { RESOURCE_PREREQUISITES } from "../generators/resource/plan";
import { listPresets, type Preset } from "../presets";
import { printable } from "../printable";
import { HUMAN_IO } from "../results/command-io";
import {
  LIST_ALWAYS_FIELDS,
  LIST_MODULE_FIELDS,
  type ListData,
  type ListGenerator,
  listAnswersOf,
  listCandidate,
  listCursorScope,
  listModule,
  listPreset,
} from "../results/list";
import { VALUE_FLAG } from "./flags";

export interface ListOptions {
  /**
   * If set, also surface third-party modules registered in
   * `<cwd>/anbase.config.ts`, and list installed keyword packages that are
   * not registered (without importing them). If unset, only bundled modules
   * are listed.
   */
  cwd?: string;
  /** Module ids to list; empty lists every module. */
  ids?: readonly string[];
  /** `--fields`: module fields to keep in the --json result. */
  fields?: string;
  /** `--limit`: modules per --json page. */
  limit?: string;
  /** `--cursor`: the page an earlier --json run named in `nextCursor`. */
  cursor?: string;
}

export async function listCommand(
  opts: ListOptions = {},
  io: CommandIo = HUMAN_IO,
): Promise<CommandOutcome<ListData>> {
  assertJsonOnly(io.json, {
    [VALUE_FLAG.fields]: opts.fields,
    [VALUE_FLAG.limit]: opts.limit,
    [VALUE_FLAG.cursor]: opts.cursor,
  });
  const fields = parseFields(
    opts.fields,
    LIST_MODULE_FIELDS,
    LIST_ALWAYS_FIELDS,
  );
  const limit = parseLimit(opts.limit);
  const presets = listPresets();
  const modules = filterModules(
    await listModules(opts.cwd),
    opts.ids ?? [],
    opts.cwd,
  );
  const candidates = opts.cwd ? await listUnregisteredCandidates(opts.cwd) : [];
  if (!io.json) printList(presets, modules, candidates, opts.cwd);

  const page = pageOf(modules, {
    limit,
    cursor: opts.cursor,
    scope: listCursorScope(opts.ids ?? []),
  });
  const entries = page.items.map(listModule);
  return {
    data: {
      presets: wantsPresets(opts) ? presets.map(listPreset) : [],
      generators: wantsPresets(opts) ? [resourceGenerator()] : [],
      modules: fields
        ? entries.map((entry) => project(entry, fields))
        : entries,
      total: page.total,
      truncated: page.truncated,
      nextCursor: page.nextCursor,
      candidates: candidates.map(listCandidate),
    },
  };
}

/** Presets come with the whole first page only: a filter, a projection or a later page asks about modules. */
function resourceGenerator(): ListGenerator {
  return {
    id: RESOURCE_GENERATOR_ID,
    version: RESOURCE_GENERATOR_VERSION,
    command: cliLine(CLI_COMMAND.generate, GENERATE_TARGET.resource, "<name>"),
    requires: RESOURCE_PREREQUISITES,
    answers: listAnswersOf(RESOURCE_ANSWER_SPECS),
  };
}

function wantsPresets(opts: ListOptions): boolean {
  const narrowed =
    Boolean(opts.ids?.length) ||
    opts.fields !== undefined ||
    opts.cursor !== undefined;
  return !narrowed;
}

function unknownModulesError(
  unknown: readonly string[],
  known: readonly string[],
  cwd: string | undefined,
): CliError {
  const [first = ""] = unknown;
  return new CliError({
    code: CLI_ERROR_CODE.UNKNOWN_MODULE,
    message: `Unknown module(s): ${unknown.map(printable).join(", ")}. Run ${cliLine(CLI_COMMAND.list)} to see every module.`,
    param: first,
    suggestion: closestMatch(first, known),
    next: [
      nextStepIn(cwd, {
        command: cliLine(CLI_COMMAND.list, flagSpelling(BOOLEAN_FLAG.json)),
        when: "to list every module",
      }),
    ],
  });
}

/** Keeps discovery order; an id no loaded module has is refused rather than listed as nothing. */
function filterModules(
  modules: readonly AnswerableModule[],
  ids: readonly string[],
  cwd: string | undefined,
): readonly AnswerableModule[] {
  if (!ids.length) return modules;
  const known = modules.map((mod) => mod.id);
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length) throw unknownModulesError(unknown, known, cwd);
  return modules.filter((mod) => ids.includes(mod.id));
}

function printList(
  presets: readonly Preset[],
  modules: readonly AnswerableModule[],
  candidates: readonly ModuleCandidate[],
  cwd: string | undefined,
): void {
  console.log(colors.bold("\nPresets\n"));
  for (const preset of presets) {
    const status = preset.available
      ? colors.green("ready")
      : colors.gray("planned");
    console.log(
      `  ${colors.cyan(preset.id.padEnd(10))}  ${status}  ${preset.description}`,
    );
  }

  console.log(colors.bold("\nGenerators\n"));
  const generator = resourceGenerator();
  console.log(
    `  ${colors.cyan(generator.command)}  ${colors.gray(`v${generator.version}`)}`,
  );
  for (const [key, spec] of Object.entries(RESOURCE_ANSWER_SPECS)) {
    console.log(
      `    ${colors.dim("--answer")} ${RESOURCE_GENERATOR_ID}.${key}=${answerValues(spec)}  ${colors.dim(spec.description)}`,
    );
  }

  console.log(colors.bold("\nModules\n"));
  for (const mod of modules) {
    console.log(
      `  ${colors.cyan(mod.id.padEnd(14))}  ${colors.gray(`v${mod.version}`)}  ${mod.description}`,
    );
    for (const line of answerLines(mod)) console.log(line);
  }
  if (cwd) printUnregistered(candidates);
  console.log();
}

function printUnregistered(unregistered: readonly ModuleCandidate[]): void {
  if (!unregistered.length) return;
  console.log(
    colors.bold(
      `\nInstalled, not registered (not loaded; \`${cliLine(CLI_COMMAND.add, "<package>")}\` reviews and registers one)\n`,
    ),
  );
  for (const candidate of unregistered) {
    console.log(
      `  ${colors.cyan(printable(candidate.name))}  ${colors.gray(`v${printable(candidate.version)}`)}`,
    );
  }
}

function answerValues(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "boolean":
      return "true|false";
    case "choice":
      return spec.values.join("|");
    case "choices":
      return spec.values.join(",");
    case "integer":
      return `${spec.min}..${spec.max}`;
    case "text":
      return spec.format;
  }
}

function answerLines(mod: AnswerableModule): string[] {
  return Object.entries(mod.answerSpecs ?? {}).map(
    ([key, spec]) =>
      `    ${colors.dim("--answer")} ${mod.id}.${key}=${answerValues(spec)}  ${colors.dim(spec.description)}`,
  );
}
