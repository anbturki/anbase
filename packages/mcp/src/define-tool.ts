import type { Logger } from "@anbase/logger";
import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { runGuarded } from "./run-guarded";
import { registerTypedTool } from "./sdk-register";
import { prepareTool, type ToolSpec } from "./tool-registration";

export type { ToolSpec } from "./tool-registration";

export function defineTool<
  Input extends z.ZodTypeAny,
  Output extends z.ZodTypeAny | undefined = undefined,
>(
  server: McpServer,
  logger: Logger,
  spec: ToolSpec<Input, Output>,
  authorize: (args: z.infer<Input>) => void | Promise<void>,
  run: (args: z.infer<Input>) => Promise<unknown> | unknown,
): void {
  const tool = prepareTool(spec);
  registerTypedTool(server, spec.name, tool.config, (args) =>
    runGuarded(
      () => authorize(args),
      async () => tool.check(await run(args)),
      logger,
      tool.present,
    ),
  );
}
