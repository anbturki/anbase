import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, readFlags } from "./types";

/**
 * Serves MCP over stdio until the client closes its input. The server and
 * the MCP SDK load only here (a chunk of their own), so other commands do not
 * pay for them.
 */
export const mcpHandler: CommandHandler = async (line) => {
  const { values } = readFlags(line, CLI_COMMAND.mcp);
  const { cwd, "read-only": readOnly, ...unread } = values;
  unread satisfies Record<string, never>;
  const { serveProjectMcp } = await import("../mcp/serve");
  await serveProjectMcp({ cwd, readOnly: readOnly === true });
  return { data: {} };
};
