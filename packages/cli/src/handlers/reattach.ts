import { reattachCommand } from "../commands/reattach";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const reattachHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.reattach);
  const {
    cwd,
    to,
    range,
    force,
    detail,
    "dry-run": dryRun,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await reattachCommand(
    {
      packageName: positional[0],
      cwd: cwdOf(cwd),
      to,
      range,
      force: force === true,
      detail,
      dryRun: dryRun === true,
    },
    io,
  );
};
