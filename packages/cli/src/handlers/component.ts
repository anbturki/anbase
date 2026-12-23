import { BOOLEAN_FLAG } from "../argv";
import { componentAddOutcome } from "../commands/component";
import { componentRegistryOutcome } from "../commands/component-registry";
import { VALUE_FLAG } from "../commands/flags";
import {
  CLI_COMMAND,
  COMPONENT_ACTION,
  type ComponentAction,
} from "../contract/commands";
import { unknownFlagError } from "../contract/flag-errors";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  unexpectedArgumentsError,
  unknownComponentActionError,
} from "../contract/usage-errors";
import { commandUsage } from "../flags/command-usage";
import { type CommandHandler, cwdOf, readFlags } from "./types";

const USAGE_INDENT = "       ";

const SHARED_FLAGS = [BOOLEAN_FLAG.dryRun, VALUE_FLAG.cwd] as const;

/** `component` has one flag table; each action takes only its own part of it. */
const ACTION_FLAGS: Record<ComponentAction, readonly string[]> = {
  [COMPONENT_ACTION.add]: [
    BOOLEAN_FLAG.force,
    ...SHARED_FLAGS,
    VALUE_FLAG.targetDir,
    BOOLEAN_FLAG.noManifest,
    BOOLEAN_FLAG.skipFormat,
    BOOLEAN_FLAG.noInstall,
    VALUE_FLAG.dependency,
  ],
  [COMPONENT_ACTION.registry]: [
    BOOLEAN_FLAG.force,
    ...SHARED_FLAGS,
    VALUE_FLAG.namespace,
    VALUE_FLAG.name,
    VALUE_FLAG.homepage,
    VALUE_FLAG.url,
    VALUE_FLAG.out,
  ],
};

function isComponentAction(word: string | undefined): word is ComponentAction {
  return Object.values<string | undefined>(COMPONENT_ACTION).includes(word);
}

function refuseOtherActionFlags(
  action: ComponentAction,
  values: Readonly<Record<string, unknown>>,
): void {
  const accepted = ACTION_FLAGS[action];
  const given = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([flag]) => flag);
  const refused = given.filter((flag) => !accepted.includes(flag));
  if (!refused.length) return;
  const takes = accepted.map(flagSpelling).join(", ");
  throw unknownFlagError({
    command: CLI_COMMAND.component,
    typed: refused.map(flagSpelling),
    accepted: [...accepted],
    suggestion: `${cliLine(CLI_COMMAND.component, action)} takes ${takes}`,
  });
}

export const componentHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.component);
  const [action, ...names] = positional;
  const usage = `${USAGE_INDENT}${commandUsage(CLI_COMMAND.component)}`;
  if (!isComponentAction(action)) {
    throw unknownComponentActionError(action, usage);
  }
  refuseOtherActionFlags(action, values);
  const takesNames = action === COMPONENT_ACTION.add;
  if (!takesNames && names.length) {
    throw unexpectedArgumentsError(
      cliLine(CLI_COMMAND.component, action),
      names,
      usage,
    );
  }
  const {
    force,
    "dry-run": dryRun,
    cwd,
    "target-dir": targetDir,
    "no-manifest": noManifest,
    "skip-format": skipFormat,
    "no-install": noInstall,
    dependency,
    namespace,
    name,
    homepage,
    url,
    out,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  if (action === COMPONENT_ACTION.registry) {
    return await componentRegistryOutcome(
      {
        cwd: cwdOf(cwd),
        out,
        namespace,
        name,
        homepage,
        url,
        force: force === true,
        dryRun: dryRun === true,
      },
      io,
    );
  }
  return await componentAddOutcome(
    {
      names,
      force: force === true,
      dryRun: dryRun === true,
      cwd: cwdOf(cwd),
      targetDir,
      noManifest: noManifest === true,
      skipFormat: skipFormat === true,
      noInstall: noInstall === true,
      dependencyOverrides: dependency ?? [],
    },
    io,
  );
};
