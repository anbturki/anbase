import { TOOL_EFFECT } from "@anbase/mcp";
import { SEEDED_REMOVALS } from "@anbase/scaffold";
import { z } from "zod";
import { BOOLEAN_FLAG } from "../../argv";
import { PIN_FLAGS } from "../../bumps";
import { VALUE_FLAG } from "../../commands/flags";
import { CLI_ERROR_CODE } from "../../contract/codes";
import { CLI_COMMAND } from "../../contract/commands";
import { CLI_BIN } from "../../contract/spelling";
import { BUILT_IN_MODULE_IDS } from "../../module-ids";
import { PRESET_IDS } from "../../presets";
import { MCP_TOOL } from "../tool-names";
import { trustReview } from "../trust-review";
import {
  answerFlags,
  offSwitch,
  repeatedFlag,
  switchFlag,
  valueFlag,
} from "./argv";
import {
  answers,
  detail,
  name,
  names,
  scope as npmScope,
  paths,
  projectDir,
  texts,
} from "./schemas";
import { ALWAYS, DRY_RUN, PLAN_FIRST } from "./shared";
import { DIRECTORY_KIND, operation } from "./types";

const YES = [BOOLEAN_FLAG.yes];
const APPLY = [BOOLEAN_FLAG.apply];

function forced(args: Readonly<Record<string, unknown>>): boolean {
  return args.force === true;
}

function isBuiltIn(id: unknown): boolean {
  return BUILT_IN_MODULE_IDS.some((builtIn) => builtIn === id);
}

const bumpOptions = {
  bump: z
    .boolean()
    .optional()
    .describe(
      "false leaves @anbase/* ranges below what generated code imports (default true raises them).",
    ),
  pin: names
    .optional()
    .describe(
      "@anbase/* packages to keep at their own range, recorded in the manifest.",
    ),
  unpin: names.optional().describe("Recorded pins to drop."),
};

function bumpFlags(args: {
  bump?: boolean;
  pin?: readonly string[];
  unpin?: readonly string[];
}): string[] {
  return [
    ...offSwitch(BOOLEAN_FLAG.noBump, args.bump),
    ...repeatedFlag(PIN_FLAGS.pin, args.pin),
    ...repeatedFlag(PIN_FLAGS.unpin, args.unpin),
  ];
}

const dependencies = texts
  .optional()
  .describe(
    "<name>@<range> to install in place of anbase's range for a package the run installs (an exact version, or one ^, ~, >= or = range), also over a range the project declares.",
  );

export const init = operation({
  input: z.object({
    appName: name.describe(
      "The new project's npm name; its directory is <parentDir>/<appName>.",
    ),
    preset: z
      .enum(PRESET_IDS)
      .describe(
        "empty, api (Elysia + Postgres), web (Next.js) or full (both, with auth).",
      ),
    scope: npmScope
      .optional()
      .describe("npm scope, e.g. @acme (default: derived from appName)."),
    answers,
    force: z
      .boolean()
      .optional()
      .describe("Apply into a non-empty directory, or resume a failed run."),
    dependencies,
    parentDir: projectDir.describe(
      "Where the project directory is created. Default: the server's default project directory. Must lie inside the server's roots.",
    ),
  }),
  directory: DIRECTORY_KIND.parent,
  argv: (args) => ({
    command: [CLI_COMMAND.init],
    flags: [
      ...valueFlag(VALUE_FLAG.preset, args.preset),
      ...valueFlag(VALUE_FLAG.scope, args.scope),
      ...answerFlags(args.answers),
      ...repeatedFlag(VALUE_FLAG.dependency, args.dependencies),
      ...switchFlag(BOOLEAN_FLAG.force, args.force),
    ],
    positionals: [args.appName],
  }),
  read: {
    name: MCP_TOOL.planInit,
    title: "Preview creating a project",
    description: `Lists every file, install and command creating this project would make, and the answers it would record; writes nothing. Same as \`${CLI_BIN} init --dry-run --json\`.`,
    flags: DRY_RUN,
  },
  write: {
    name: MCP_TOOL.init,
    title: "Create a project",
    description: `Creates <parentDir>/<appName> from a preset and installs its dependencies (can take minutes). Preview with ${MCP_TOOL.planInit} first. With force, it needs a confirm token: ${PLAN_FIRST}`,
    flags: YES,
    behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    needsConfirmation: forced,
  },
});

export const add = operation({
  input: z.object({
    module: name.describe(
      "A module id from list_modules, or an installed third-party module package.",
    ),
    answers,
    force: z
      .boolean()
      .optional()
      .describe(
        "Re-apply a module the project already has, with its recorded answers.",
      ),
    ...bumpOptions,
    dependencies,
    detail,
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.add],
    flags: [
      ...answerFlags(args.answers),
      ...switchFlag(BOOLEAN_FLAG.force, args.force),
      ...bumpFlags(args),
      ...repeatedFlag(VALUE_FLAG.dependency, args.dependencies),
      ...valueFlag(VALUE_FLAG.detail, args.detail),
    ],
    positionals: [args.module],
  }),
  preview: (args, cwd) => trustReview(args.module, cwd),
  read: {
    name: MCP_TOOL.planAdd,
    title: "Preview adding a module",
    description: `Lists every file adding the module (and the modules it requires) would create, update or delete, the installs, the range bumps and the answers it would record; writes nothing. Same as \`${CLI_BIN} add --dry-run --json\`.`,
    flags: DRY_RUN,
  },
  write: {
    name: MCP_TOOL.add,
    title: "Add a module",
    description: `Applies the module and the modules it requires, then installs their packages. Preview with ${MCP_TOOL.planAdd} first. A third-party package (any module that is not built in, since its code runs) and force need a confirm token: ${PLAN_FIRST}`,
    flags: YES,
    behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    needsConfirmation: (args) => forced(args) || !isBuiltIn(args.module),
  },
});

export const remove = operation({
  input: z.object({
    module: name.describe("An applied module's id."),
    seeded: z
      .enum(SEEDED_REMOVALS)
      .optional()
      .describe(
        "What happens to the module's seeded files, which hold your own code (default keep).",
      ),
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.remove],
    flags: [...valueFlag(VALUE_FLAG.seeded, args.seeded)],
    positionals: [args.module],
  }),
  read: {
    name: MCP_TOOL.planRemove,
    title: "Preview removing a module",
    description: `Reverts the module in a scratch copy and lists each file it would delete or update, each seeded file it keeps and each uninstall; changes nothing. Same as \`${CLI_BIN} remove --dry-run --json\`.`,
    flags: DRY_RUN,
  },
  write: {
    name: MCP_TOOL.remove,
    title: "Remove a module",
    description: `Reverts the module: deletes the files it generated (edits included) and uninstalls its packages. ${PLAN_FIRST}`,
    flags: YES,
    behaviour: { effect: TOOL_EFFECT.destructive },
    needsConfirmation: ALWAYS,
  },
});

export const upgrade = operation({
  input: z.object({
    modules: names
      .optional()
      .describe(
        "Limit the plan to these modules (default every applied module).",
      ),
    answers,
    adopt: paths
      .optional()
      .describe(
        "Managed projects: take the new render for these drifted files.",
      ),
    keep: paths
      .optional()
      .describe("Managed projects: keep your side, <path> or <path>:<key>."),
    take: paths
      .optional()
      .describe(
        "Managed projects: take anbase's side, <path> or <path>:<key>.",
      ),
    scope: npmScope
      .optional()
      .describe("Managed projects: migrate the npm scope to this one."),
    assumeDefaults: z.boolean().optional(),
    wiring: z
      .boolean()
      .optional()
      .describe(
        "false plans only the named modules' own files (default true also plans files wired to them).",
      ),
    ...bumpOptions,
    detail,
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.upgrade],
    flags: [
      ...answerFlags(args.answers),
      ...repeatedFlag(VALUE_FLAG.adopt, args.adopt),
      ...repeatedFlag(VALUE_FLAG.keep, args.keep),
      ...repeatedFlag(VALUE_FLAG.take, args.take),
      ...valueFlag(VALUE_FLAG.scope, args.scope),
      ...switchFlag(BOOLEAN_FLAG.assumeDefaults, args.assumeDefaults),
      ...offSwitch(BOOLEAN_FLAG.noWiring, args.wiring),
      ...bumpFlags(args),
      ...valueFlag(VALUE_FLAG.detail, args.detail),
    ],
    positionals: [...(args.modules ?? [])],
  }),
  read: {
    name: MCP_TOOL.planUpgrade,
    title: "Preview upgrading a project",
    description: `Create-once projects: the module versions it would record, the changes to make by hand, and the range bumps. Managed projects: each generated file's merge status and conflicts. Writes nothing. ok is false with ${CLI_ERROR_CODE.UPGRADE_BLOCKED} when a conflict needs keep or take. Same as \`${CLI_BIN} upgrade --json\`.`,
    flags: [],
  },
  write: {
    name: MCP_TOOL.upgrade,
    title: "Upgrade a project",
    description: `Applies the upgrade plan: records module versions, raises ranges and, in a managed project, rewrites generated files. ${PLAN_FIRST}`,
    flags: APPLY,
    behaviour: { effect: TOOL_EFFECT.destructive, openWorld: true },
    needsConfirmation: ALWAYS,
  },
});
