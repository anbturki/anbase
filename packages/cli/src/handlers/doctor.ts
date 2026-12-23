import { runDoctor } from "../commands/doctor";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const doctorHandler: CommandHandler = async (line, io) => {
  const { values } = readFlags(line, CLI_COMMAND.doctor);
  const { "fail-behind": failBehind, fields, cwd, ...unread } = values;
  unread satisfies Record<string, never>;
  return await runDoctor({ cwd: cwdOf(cwd), failBehind, fields }, io);
};
