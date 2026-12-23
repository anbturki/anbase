import { BOOLEAN_FLAG } from "../argv";
import type { FlagCommand } from "../commands/accepted-flags";
import { missingValueMessage } from "../commands/flags";
import { CliError, type CliNextStep, HUMAN_STYLE } from "./cli-error";
import { CLI_ERROR_CODE } from "./codes";
import { CLI_BIN, flagSpelling } from "./spelling";

const NO_FLAGS = "none";

const HELP_FLAG = flagSpelling(BOOLEAN_FLAG.help);

function usageCommand(command: FlagCommand): string {
  return [CLI_BIN, command, HELP_FLAG].join(" ");
}

function usageStep(command: FlagCommand): CliNextStep {
  return { command: usageCommand(command), when: "for usage" };
}

function usageSentence(command: FlagCommand): string {
  return `Run ${usageCommand(command)} for usage.`;
}

/** `trailer` is the usage text human output prints after the message. */
export function missingFlagValueError(
  flags: readonly string[],
  trailer: string,
): CliError {
  const missing = flags.map((flag) => ({ flag: flagSpelling(flag) }));
  return new CliError({
    code: CLI_ERROR_CODE.MISSING_FLAG_VALUE,
    message: missingValueMessage(flags),
    param: missing[0]?.flag,
    missing,
    human: { style: HUMAN_STYLE.labelled, trailer },
  });
}

export interface UnknownFlagsInit {
  command: FlagCommand;
  /** Each refused flag as the user typed it, without any `=value`. */
  typed: readonly string[];
  accepted: readonly string[];
  suggestion?: string;
}

export function unknownFlagError(init: UnknownFlagsInit): CliError {
  const listed = init.accepted.map(flagSpelling).join(", ");
  const accepted = listed === "" ? NO_FLAGS : listed;
  return new CliError({
    code: CLI_ERROR_CODE.UNKNOWN_FLAG,
    message: `${init.command} does not accept ${init.typed.join(", ")}. Accepted flags: ${accepted}. ${usageSentence(init.command)}`,
    param: init.typed[0],
    suggestion: init.suggestion,
    next: [usageStep(init.command)],
  });
}

/** `valued`: each switch with the value it was given, e.g. `--dry-run=yes`. */
export function switchValueError(
  command: FlagCommand,
  valued: readonly string[],
): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${command} switches take no value: ${valued.join(", ")}. ${usageSentence(command)}`,
    param: valued[0],
    next: [usageStep(command)],
  });
}

/** A refusal from node's parser that the flag checks did not name first. */
export function flagParseError(command: FlagCommand, reason: string): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${command}: ${reason} ${usageSentence(command)}`,
    next: [usageStep(command)],
  });
}
