import { generateOutcome } from "../commands/generate";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const generateHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.generate);
  const {
    description,
    answer,
    "dry-run": dryRun,
    detail,
    yes,
    cwd,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  const [target, name] = positional;
  return await generateOutcome(
    {
      target,
      name,
      description,
      answers: answer ?? [],
      dryRun: dryRun === true,
      detail,
      yes: yes === true,
      cwd: cwdOf(cwd),
    },
    io,
  );
};
