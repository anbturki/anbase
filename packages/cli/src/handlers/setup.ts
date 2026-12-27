import { runSetup } from "../commands/setup";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const setupHandler: CommandHandler = async (line, io) => {
  const { values } = readFlags(line, CLI_COMMAND.setup);
  const { set, "skip-checks": skipChecks, yes: _, cwd, ...unread } = values;
  unread satisfies Record<string, never>;
  return await runSetup(
    { cwd: cwdOf(cwd), set: set ?? [], skipChecks: skipChecks === true },
    io,
  );
};
