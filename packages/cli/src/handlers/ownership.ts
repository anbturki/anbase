import { ownershipCommand } from "../commands/ownership";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const ownershipHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.ownership);
  const { apply, cwd, ...unread } = values;
  unread satisfies Record<string, never>;
  return await ownershipCommand(
    { target: positional[0], apply: apply === true, cwd: cwdOf(cwd) },
    io,
  );
};
