import { z } from "zod";
import { VALUE_FLAG } from "../../commands/flags";
import { CLI_ERROR_CODE } from "../../contract/codes";
import { CLI_COMMAND } from "../../contract/commands";
import { PAGE_LIMITS } from "../../contract/select";
import { CLI_BIN } from "../../contract/spelling";
import { BEHIND_LEVELS } from "../../eject/constants";
import { EJECT_FLAG } from "../../eject/flags";
import { DOCTOR_SECTIONS } from "../../results/doctor";
import { LIST_MODULE_FIELDS, type ListModuleField } from "../../results/list";
import { MCP_TOOL } from "../tool-names";
import { valueFlag } from "./argv";
import { name, names, projectDir, text } from "./schemas";
import { DIRECTORY_KIND, operation } from "./types";

const FIELD_SEPARATOR = ",";
const ANSWER_SCHEMA_FIELDS = [
  "version",
  "answers",
] as const satisfies readonly ListModuleField[];

function joined(values: readonly string[] | undefined): string | undefined {
  return values?.join(FIELD_SEPARATOR);
}

export const listModules = operation({
  input: z.object({
    moduleIds: names
      .optional()
      .describe(
        "Only these modules. Name the ones you need: cheaper than listing all.",
      ),
    fields: z
      .array(z.enum(LIST_MODULE_FIELDS))
      .max(LIST_MODULE_FIELDS.length)
      .optional()
      .describe(
        "Module fields to keep (id is always kept). answers is the costliest field.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(PAGE_LIMITS.max)
      .optional()
      .describe(`Modules per page (default ${PAGE_LIMITS.default}).`),
    cursor: text
      .optional()
      .describe(
        "The nextCursor a previous page returned, with the same moduleIds.",
      ),
    projectDir: projectDir.describe(
      "A project whose anbase.config.ts registers third-party modules to list too. Omit to list the built-in modules only.",
    ),
  }),
  directory: DIRECTORY_KIND.optionalProject,
  argv: (args) => ({
    command: [CLI_COMMAND.list],
    flags: [
      ...valueFlag(VALUE_FLAG.fields, joined(args.fields)),
      ...valueFlag(VALUE_FLAG.limit, args.limit),
      ...valueFlag(VALUE_FLAG.cursor, args.cursor),
    ],
    positionals: [...(args.moduleIds ?? [])],
  }),
  read: {
    name: MCP_TOOL.listModules,
    title: "List modules, presets and their options",
    description: `Start here. Lists anbase's presets and modules: id, requires, conflicts, observes and answers (each option's kind, default and allowed values, which ${MCP_TOOL.planInit} and ${MCP_TOOL.planAdd} take as answers; ${MCP_TOOL.answerSchema} returns one module's alone). Name moduleIds and fields to keep the reply small; without them it returns a page of every module with every option. Same result as \`${CLI_BIN} list --json\`.`,
    flags: [],
  },
});

export const answerSchema = operation({
  input: z.object({
    module: name.describe(
      "The module id, e.g. auth. A third-party module needs projectDir, the project whose anbase.config.ts registers it.",
    ),
    projectDir: projectDir.describe(
      "A project whose anbase.config.ts registers the module. Omit for a built-in module.",
    ),
  }),
  directory: DIRECTORY_KIND.optionalProject,
  argv: (args) => ({
    command: [CLI_COMMAND.list],
    flags: [...valueFlag(VALUE_FLAG.fields, joined(ANSWER_SCHEMA_FIELDS))],
    positionals: [args.module],
  }),
  read: {
    name: MCP_TOOL.answerSchema,
    title: "Get one module's options",
    description: `One module's answers: each option's kind, description, default and allowed values (values, min/max, or pattern and format), the keys ${MCP_TOOL.planInit} and ${MCP_TOOL.planAdd} take as answers ("<module>.<key>"), plus the module's version. data.modules holds the one module; a module with no options has no answers key. An unknown id fails with ${CLI_ERROR_CODE.UNKNOWN_MODULE} and a suggestion. Same result as \`${CLI_BIN} list <module> --fields ${ANSWER_SCHEMA_FIELDS.join(FIELD_SEPARATOR)} --json\`.`,
    flags: [],
  },
});

export const doctor = operation({
  input: z.object({
    projectDir,
    failBehind: z
      .enum(BEHIND_LEVELS)
      .optional()
      .describe(
        "Fail when an ejected package is at least this far behind its latest release (default none).",
      ),
    fields: z
      .array(z.enum(DOCTOR_SECTIONS))
      .max(DOCTOR_SECTIONS.length)
      .optional()
      .describe(
        "Sections to keep; findings alone is the cheapest useful answer.",
      ),
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.doctor],
    flags: [
      ...valueFlag(EJECT_FLAG.failBehind, args.failBehind),
      ...valueFlag(VALUE_FLAG.fields, joined(args.fields)),
    ],
    positionals: [],
  }),
  read: {
    name: MCP_TOOL.doctor,
    title: "Check a project's health",
    description: `Reports a project's modules, ownership mode, ejected packages and findings: @anbase/* ranges below what generated code imports (with the bun add that fixes each), ejected copies that resolve twice or fall behind. ok is false with code ${CLI_ERROR_CODE.CHECK_FAILED} when a finding is an error; data still holds the findings. Same result as \`${CLI_BIN} doctor --json\`.`,
    flags: [],
    openWorld: true,
  },
});
