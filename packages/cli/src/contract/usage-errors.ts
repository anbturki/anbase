import { BOOLEAN_FLAG } from "../argv";
import { VALUE_FLAG } from "../commands/flags";
import { CliError, HUMAN_STYLE } from "./cli-error";
import { CLI_ERROR_CODE } from "./codes";
import { CLI_BIN, flagSpelling } from "./spelling";

function helpCommand(): string {
  return [CLI_BIN, flagSpelling(BOOLEAN_FLAG.help)].join(" ");
}

/** `trailer` is the usage text human output prints after the message. */
export function unknownCommandError(word: string, trailer: string): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.UNKNOWN_COMMAND,
    message: `Unknown command: ${word}`,
    next: [{ command: helpCommand(), when: "to list the commands" }],
    human: { style: HUMAN_STYLE.plain, trailer },
  });
}

export function unknownPresetError(preset: string): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `Unknown preset: ${preset}`,
    param: flagSpelling(VALUE_FLAG.preset),
    human: { style: HUMAN_STYLE.plain },
  });
}

export function unknownComponentActionError(
  action: string | undefined,
  trailer: string,
): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.UNKNOWN_COMMAND,
    message: `Unknown component action: ${action ?? "(none)"}`,
    human: { style: HUMAN_STYLE.labelled, trailer },
  });
}

/** An action that takes no arguments was given some. */
export function unexpectedArgumentsError(
  line: string,
  args: readonly string[],
  trailer: string,
): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${line} takes no arguments: ${args.join(" ")}`,
    param: args[0],
    human: { style: HUMAN_STYLE.labelled, trailer },
  });
}
