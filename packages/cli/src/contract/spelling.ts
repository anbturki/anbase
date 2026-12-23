import type { CliCommand } from "./commands";

/** The binary every next step, hint and usage line names. */
export const CLI_BIN = "anbase";

/** The red label human mode prints before an error message. */
export const ERROR_LABEL = "error";

/** The yellow label human mode prints before a warning. */
export const WARN_LABEL = "warn";

/** `--name`: how a long flag is written on the command line. */
export function flagSpelling(name: string): string {
  return `--${name}`;
}

/** `anbase <command> <args...>`, for next steps and hints built from templates, never from argv. */
export function cliLine(
  command: CliCommand,
  ...args: readonly string[]
): string {
  return [CLI_BIN, command, ...args].join(" ");
}
