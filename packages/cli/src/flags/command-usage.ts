import {
  EJECT_EXPORTS_MODES,
  EJECT_SOURCES,
  LINK_STRATEGIES,
  SEEDED_REMOVALS,
  WORKSPACE_MANAGERS,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { PIN_FLAGS } from "../bumps";
import {
  COMMAND_FLAGS,
  FLAG_KIND,
  type SwitchSpec,
  type ValueSpec,
} from "../commands/accepted-flags";
import { DETAIL_LEVELS, VALUE_FLAG, type ValueFlag } from "../commands/flags";
import {
  CLI_COMMAND,
  type CliCommand,
  COMPONENT_ACTION,
  GENERATE_TARGET,
  OWNERSHIP_TARGETS,
} from "../contract/commands";
import { CLI_BIN, cliLine, flagSpelling } from "../contract/spelling";
import {
  BEHIND_LEVELS,
  LATEST_RELEASE,
  RANGE_STYLES,
  UPSTREAM_DELIVERIES,
} from "../eject/constants";
import { EJECT_FLAG } from "../eject/flags";

const CHOICE_SEPARATOR = "|";
const REPEATABLE = "...";

function choices(values: readonly string[]): string {
  return values.join(CHOICE_SEPARATOR);
}

/** What a value flag's usage names in place of its value, the same on every command unless overridden below. */
function valuePlaceholders(): Record<ValueFlag, string> {
  return {
    [VALUE_FLAG.preset]: "<id>",
    [VALUE_FLAG.scope]: "<scope>",
    [VALUE_FLAG.answer]: "<module>.<key>=<value>",
    [VALUE_FLAG.cwd]: "<path>",
    [VALUE_FLAG.adopt]: "<path>",
    [VALUE_FLAG.keep]: "<path>[:<key>]",
    [VALUE_FLAG.take]: "<path>[:<key>]",
    [PIN_FLAGS.pin]: "<package>",
    [PIN_FLAGS.unpin]: "<package>",
    [VALUE_FLAG.targetDir]: "<path>",
    [VALUE_FLAG.dependency]: "<name@range>",
    [VALUE_FLAG.description]: "<text>",
    [VALUE_FLAG.fields]: "<field,...>",
    [VALUE_FLAG.limit]: "<n>",
    [VALUE_FLAG.cursor]: "<cursor>",
    [VALUE_FLAG.detail]: choices(DETAIL_LEVELS),
    [VALUE_FLAG.seeded]: choices(SEEDED_REMOVALS),
    [VALUE_FLAG.namespace]: "<@name>",
    [VALUE_FLAG.name]: "<name>",
    [VALUE_FLAG.homepage]: "<url>",
    [VALUE_FLAG.url]: "<url-with-{name}>",
    [VALUE_FLAG.out]: "<path>",
    [VALUE_FLAG.set]: "<NAME>=<value>",
    [EJECT_FLAG.source]: choices(EJECT_SOURCES),
    [EJECT_FLAG.repo]: "<url|path>",
    [EJECT_FLAG.dir]: "<path>",
    [EJECT_FLAG.exports]: choices(EJECT_EXPORTS_MODES),
    [EJECT_FLAG.link]: choices(LINK_STRATEGIES),
    [EJECT_FLAG.manager]: choices(WORKSPACE_MANAGERS),
    [EJECT_FLAG.delivery]: choices(UPSTREAM_DELIVERIES),
    [EJECT_FLAG.upstreamRepo]: "<owner/repo>",
    [EJECT_FLAG.pushRepo]: "<owner/repo>",
    [EJECT_FLAG.baseBranch]: "<branch>",
    [EJECT_FLAG.branch]: "<template>",
    [EJECT_FLAG.title]: "<template>",
    [EJECT_FLAG.body]: "<template>",
    [EJECT_FLAG.patchDir]: "<path>",
    [EJECT_FLAG.patchFile]: "<template>",
    [EJECT_FLAG.githubHost]: "<host>",
    [EJECT_FLAG.to]: `<version|${LATEST_RELEASE}>`,
    [EJECT_FLAG.range]: choices(RANGE_STYLES),
    [EJECT_FLAG.failBehind]: choices(BEHIND_LEVELS),
  };
}

/** A command's own name for a value, where the shared one would mislead. */
function placeholderOverrides(
  command: CliCommand,
): Partial<Record<ValueFlag, string>> {
  if (command === CLI_COMMAND.doctor) {
    return { [VALUE_FLAG.fields]: "<section,...>" };
  }
  return {};
}

/** The words before a command's flags: its arguments, and a subcommand where it has one. */
function positionals(command: CliCommand): readonly string[] {
  switch (command) {
    case CLI_COMMAND.init:
      return ["[app-name]"];
    case CLI_COMMAND.add:
      return ["<module-id|package>"];
    case CLI_COMMAND.remove:
      return ["<module-id>"];
    case CLI_COMMAND.upgrade:
    case CLI_COMMAND.list:
      return ["[module-id...]"];
    case CLI_COMMAND.ownership:
      return [choices(OWNERSHIP_TARGETS)];
    case CLI_COMMAND.component:
      return [choices(Object.values(COMPONENT_ACTION)), "[name...]"];
    case CLI_COMMAND.generate:
      return [choices(Object.values(GENERATE_TARGET)), "<name>"];
    case CLI_COMMAND.eject:
    case CLI_COMMAND.upstream:
    case CLI_COMMAND.reattach:
      return ["<package>"];
    case CLI_COMMAND.setup:
    case CLI_COMMAND.doctor:
    case CLI_COMMAND.mcp:
      return [];
  }
}

function placeholderOf(
  flag: string,
  placeholders: Readonly<Record<string, string>>,
): string {
  const placeholder = placeholders[flag];
  if (placeholder === undefined) {
    throw new Error(`${flagSpelling(flag)} has no usage placeholder.`);
  }
  return placeholder;
}

function flagUsage(
  flag: string,
  spec: SwitchSpec | ValueSpec,
  placeholders: Readonly<Record<string, string>>,
): string {
  if (spec.type === FLAG_KIND.boolean) return `[${flagSpelling(flag)}]`;
  const optional = `[${flagSpelling(flag)} ${placeholderOf(flag, placeholders)}]`;
  return spec.multiple ? `${optional}${REPEATABLE}` : optional;
}

/**
 * The command's usage line, built from its flag table in table order, so a
 * renamed command or flag renames every usage line with it.
 */
export function commandUsage(command: CliCommand): string {
  const placeholders = {
    ...valuePlaceholders(),
    ...placeholderOverrides(command),
  };
  const flags = Object.entries(COMMAND_FLAGS[command]).map(([flag, spec]) =>
    flagUsage(flag, spec, placeholders),
  );
  return cliLine(command, ...positionals(command), ...flags);
}

/** `anbase --help`: the line help ends its usage list with. */
export const HELP_USAGE = `${CLI_BIN} ${flagSpelling(BOOLEAN_FLAG.help)}`;
