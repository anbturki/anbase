import { CLI_COMMAND, type CliCommand } from "../contract/commands";
import { addHandler } from "./add";
import { componentHandler } from "./component";
import { doctorHandler } from "./doctor";
import { ejectHandler } from "./eject";
import { generateHandler } from "./generate";
import { initHandler } from "./init";
import { listHandler } from "./list";
import { mcpHandler } from "./mcp";
import { ownershipHandler } from "./ownership";
import { reattachHandler } from "./reattach";
import { removeHandler } from "./remove";
import { setupHandler } from "./setup";
import type { CommandHandler } from "./types";
import { upgradeHandler } from "./upgrade";
import { upstreamHandler } from "./upstream";

export type { CommandHandler } from "./types";

/** Every command's handler; a command missing here fails tsc. */
export const COMMAND_HANDLERS = {
  [CLI_COMMAND.init]: initHandler,
  [CLI_COMMAND.setup]: setupHandler,
  [CLI_COMMAND.add]: addHandler,
  [CLI_COMMAND.remove]: removeHandler,
  [CLI_COMMAND.upgrade]: upgradeHandler,
  [CLI_COMMAND.ownership]: ownershipHandler,
  [CLI_COMMAND.component]: componentHandler,
  [CLI_COMMAND.generate]: generateHandler,
  [CLI_COMMAND.eject]: ejectHandler,
  [CLI_COMMAND.upstream]: upstreamHandler,
  [CLI_COMMAND.reattach]: reattachHandler,
  [CLI_COMMAND.list]: listHandler,
  [CLI_COMMAND.doctor]: doctorHandler,
  [CLI_COMMAND.mcp]: mcpHandler,
} as const satisfies Record<CliCommand, CommandHandler>;
