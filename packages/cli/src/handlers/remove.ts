import { removeOutcome } from "../commands/remove";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const removeHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.remove);
  const { yes, "dry-run": dryRun, seeded, cwd, ...unread } = values;
  unread satisfies Record<string, never>;
  return await removeOutcome(
    {
      moduleId: positional[0],
      yes: yes === true,
      dryRun: dryRun === true,
      seeded,
      cwd: cwdOf(cwd),
    },
    io,
  );
};
