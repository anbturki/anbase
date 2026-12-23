import { addCommand } from "../commands/add";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const addHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.add);
  const {
    answer,
    yes,
    force,
    "dry-run": dryRun,
    "no-bump": noBump,
    pin,
    unpin,
    dependency,
    detail,
    cwd,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await addCommand(
    {
      moduleId: positional[0],
      yes: yes === true,
      force: force === true,
      bump: noBump !== true,
      pin: pin ?? [],
      unpin: unpin ?? [],
      dependencies: dependency ?? [],
      dryRun: dryRun === true,
      detail,
      cwd: cwdOf(cwd),
      answers: answer ?? [],
    },
    io,
  );
};
