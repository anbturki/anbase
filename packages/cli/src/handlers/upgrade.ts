import { upgradeCommand } from "../commands/upgrade";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const upgradeHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.upgrade);
  const {
    apply,
    adopt,
    keep,
    take,
    answer,
    scope,
    "assume-defaults": assumeDefaults,
    "no-wiring": noWiring,
    "no-bump": noBump,
    pin,
    unpin,
    detail,
    cwd,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await upgradeCommand(
    {
      moduleIds: positional,
      apply: apply === true,
      adopt: adopt ?? [],
      keep: keep ?? [],
      take: take ?? [],
      answers: answer ?? [],
      scope,
      assumeDefaults: assumeDefaults === true,
      wiring: noWiring !== true,
      bump: noBump !== true,
      pin: pin ?? [],
      unpin: unpin ?? [],
      detail,
      cwd: cwdOf(cwd),
    },
    io,
  );
};
