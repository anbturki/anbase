import type {
  CallToolResult,
  McpServer,
  ServerContext,
  StandardSchemaWithJSON,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import type { z } from "zod";

/** What a tool callback gets besides its arguments, as far as anbase uses it. */
export interface ToolCallExtra {
  /** Aborts when the client cancels the request or the connection closes. */
  signal: AbortSignal;
}

export interface ToolRegistration<S extends z.ZodTypeAny> {
  title: string;
  description: string;
  inputSchema: S;
  outputSchema?: z.ZodObject;
  annotations?: ToolAnnotations;
}

export type TypedToolCallback<S extends z.ZodTypeAny> = (
  args: z.infer<S>,
  extra: ToolCallExtra,
) => Promise<CallToolResult>;

/** The one place the SDK's per-request context becomes anbase's `ToolCallExtra`. */
export function toolCallExtra(ctx: ServerContext): ToolCallExtra {
  return { signal: ctx.mcpReq.signal };
}

/**
 * Registers a tool whose arguments are typed by its zod input schema. The
 * SDK types the callback's arguments with a conditional type that stays
 * unresolved behind a generic schema, so the schema is passed as a plain
 * `StandardSchemaWithJSON` and the arguments, which the SDK has already
 * validated against that same schema, are read back as its output type.
 */
export function registerTypedTool<S extends z.ZodTypeAny>(
  server: McpServer,
  name: string,
  config: ToolRegistration<S>,
  cb: TypedToolCallback<S>,
): void {
  const inputSchema: StandardSchemaWithJSON = config.inputSchema;
  server.registerTool(
    name,
    { ...config, inputSchema },
    (args: unknown, ctx: ServerContext) =>
      cb(args as z.infer<S>, toolCallExtra(ctx)),
  );
}
