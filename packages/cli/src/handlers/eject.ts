import { ejectCommand } from "../commands/eject";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const ejectHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.eject);
  const {
    cwd,
    source,
    repo,
    dir,
    exports,
    link,
    manager,
    "no-pin": noPin,
    "no-install": noInstall,
    "dry-run": dryRun,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await ejectCommand(
    {
      packageName: positional[0],
      cwd: cwdOf(cwd),
      source,
      repo,
      dir,
      exports,
      link,
      manager,
      pin: noPin !== true,
      install: noInstall !== true,
      dryRun: dryRun === true,
    },
    io,
  );
};
