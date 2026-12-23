import { resolve } from "node:path";
import { listCommand } from "../commands/list";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, readFlags } from "./types";

// No cwd default: without --cwd, list shows the built-in modules only.
export const listHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.list);
  const { fields, limit, cursor, cwd, ...unread } = values;
  unread satisfies Record<string, never>;
  return await listCommand(
    { cwd: cwd && resolve(cwd), ids: positional, fields, limit, cursor },
    io,
  );
};
