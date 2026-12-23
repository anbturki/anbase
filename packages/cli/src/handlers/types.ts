import { resolve } from "node:path";
import type { ParsedArgv } from "../argv";
import { COMMAND_FLAGS } from "../commands/accepted-flags";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import type { CliCommand } from "../contract/commands";
import type { EnvelopeData } from "../contract/envelope";
import { type CommandFlags, readCommandFlags } from "../flags/parse";

/**
 * One command's entry point: reads its flag table, builds the command's
 * options and returns its outcome. Each handler destructures its values whole
 * and checks nothing is left over (`unread satisfies Record<string, never>`),
 * so a flag the parser accepts is always passed on.
 */
export type CommandHandler = (
  line: ParsedArgv,
  io: CommandIo,
) => Promise<CommandOutcome<EnvelopeData>>;

/** The command's flags, strictly parsed against its own table. */
export function readFlags<C extends CliCommand>(
  line: ParsedArgv,
  command: C,
): CommandFlags<(typeof COMMAND_FLAGS)[C]> {
  return readCommandFlags(line, command, COMMAND_FLAGS[command]);
}

/** `--cwd`, else where the CLI runs. */
export function cwdOf(cwd: string | undefined): string {
  return resolve(cwd ?? process.cwd());
}
