import { BOOLEAN_FLAG, flagBool, type ParsedArgv } from "./argv";
import { CLI_VERSION } from "./cli-version";
import { type FlagCommand, flagCommandOf } from "./commands/accepted-flags";
import { EXIT_CODES } from "./contract/codes";
import { type CommandIo, reportOutcome } from "./contract/command-outcome";
import {
  type EnvelopeCommand,
  META_COMMAND,
  resolveCommand,
} from "./contract/commands";
import type { EnvelopeData } from "./contract/envelope";
import type { Reporter } from "./contract/reporter";
import { unknownCommandError } from "./contract/usage-errors";
import { checkCommandFlags } from "./flags/parse";
import { COMMAND_USAGE, helpText } from "./flags/usage";
import { COMMAND_HANDLERS } from "./handlers";

/** `--help --json`: each command's usage line, the discovery call for an agent. */
function helpData(): EnvelopeData {
  const commands = Object.entries(COMMAND_USAGE).map(([command, usage]) => ({
    command,
    usage,
  }));
  return { commands };
}

function asksForHelp(line: ParsedArgv): boolean {
  return (
    flagBool(line.flags, BOOLEAN_FLAG.help) ||
    line.command === META_COMMAND.help
  );
}

function asksForVersion(line: ParsedArgv): boolean {
  return flagBool(line.flags, BOOLEAN_FLAG.version);
}

export function envelopeCommandOf(
  line: ParsedArgv,
): EnvelopeCommand | undefined {
  if (asksForHelp(line)) return META_COMMAND.help;
  if (asksForVersion(line)) return META_COMMAND.version;
  return resolveCommand(line.command);
}

/** The command the line names, its flags checked; help and version still win over an unknown command word. */
function commandOf(line: ParsedArgv): FlagCommand | undefined {
  const command = flagCommandOf(line.command);
  if (command !== undefined) {
    checkCommandFlags(line, command, helpText());
    return command;
  }
  if (asksForHelp(line) || asksForVersion(line)) return undefined;
  throw unknownCommandError(line.command ?? "", helpText());
}

/** Runs one command line and reports its result; the same path for the terminal and for the MCP server. */
export async function runLine(
  line: ParsedArgv,
  io: CommandIo,
  reporter: Reporter,
): Promise<number> {
  const command = commandOf(line);

  if (command === META_COMMAND.help || asksForHelp(line)) {
    reporter.succeed(META_COMMAND.help, {
      data: helpData(),
      human: helpText(),
    });
    return EXIT_CODES.ok;
  }

  if (command === undefined || asksForVersion(line)) {
    reporter.succeed(META_COMMAND.version, {
      data: { version: CLI_VERSION },
      human: CLI_VERSION,
    });
    return EXIT_CODES.ok;
  }

  const outcome = await COMMAND_HANDLERS[command](line, io);
  return reportOutcome(reporter, command, outcome);
}
