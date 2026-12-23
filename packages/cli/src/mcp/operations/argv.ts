import { OPTION_TERMINATOR } from "../../argv";
import { VALUE_FLAG } from "../../commands/flags";
import { flagSpelling } from "../../contract/spelling";
import type { CommandLine } from "./types";

/** Answer values as a tool takes them; the CLI receives each as `<module>.<key>=<value>`. */
export type AnswerValues = Readonly<Record<string, string | number | boolean>>;

/**
 * Every value goes in one `--flag=value` token, so a value starting with a
 * dash is never read as a flag. Tokens reach the parser as an array: no shell
 * ever sees them.
 */
export function valueFlag(
  flag: string,
  value: string | number | undefined,
): string[] {
  if (value === undefined) return [];
  return [`${flagSpelling(flag)}=${value}`];
}

export function repeatedFlag(
  flag: string,
  values: readonly string[] | undefined,
): string[] {
  return (values ?? []).flatMap((value) => valueFlag(flag, value));
}

export function switchFlag(flag: string, on: boolean | undefined): string[] {
  return on === true ? [flagSpelling(flag)] : [];
}

/** The `--no-<x>` switch, given when an option the tool takes as on-by-default is turned off. */
export function offSwitch(flag: string, value: boolean | undefined): string[] {
  return switchFlag(flag, value === false);
}

export function answerFlags(answers: AnswerValues | undefined): string[] {
  const entries = Object.entries(answers ?? {});
  return entries.flatMap(([key, value]) =>
    valueFlag(VALUE_FLAG.answer, `${key}=${String(value)}`),
  );
}

/** The tokens the parser reads: the command, its flags, `extra` switches, then `--` and the positionals. */
export function tokensOf(
  line: CommandLine,
  extra: readonly string[],
): string[] {
  const positionals = line.positionals ?? [];
  const tail = positionals.length ? [OPTION_TERMINATOR, ...positionals] : [];
  return [...line.command, ...line.flags, ...extra, ...tail];
}

/** A token that needs no quoting in a POSIX shell. */
const SHELL_SAFE = /^[A-Za-z0-9@%+=:,./_-]+$/;

function shellQuoted(token: string): string {
  if (SHELL_SAFE.test(token)) return token;
  return `'${token.replaceAll("'", `'\\''`)}'`;
}

/** The command a person would type for the same run, for display only: it is never executed. */
export function commandLine(bin: string, argv: readonly string[]): string {
  return [bin, ...argv].map(shellQuoted).join(" ");
}
