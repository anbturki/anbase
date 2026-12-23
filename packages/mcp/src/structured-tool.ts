import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { type ToolBehaviour, toolAnnotations } from "./annotations";
import { toolError, UNEXPECTED_FAILURE } from "./result";
import { registerTypedTool, type ToolCallExtra } from "./sdk-register";

/** A tool whose every result, failures included, is structured: it declares its output schema and its behaviour. */
export interface StructuredToolSpec<Input extends z.ZodTypeAny> {
  name: string;
  title: string;
  description: string;
  input: Input;
  output: z.ZodObject;
  behaviour: ToolBehaviour;
}

export interface StructuredToolOptions {
  onUnexpected: (error: unknown, tool: string) => void;
  /**
   * What the caller sees when `run` throws. Default: `toolError(UNEXPECTED_FAILURE)`.
   * Clients validate `structuredContent` against the output schema on failures
   * too, so a tool whose schema `{ ok, error }` does not fit returns its own shape here.
   */
  unexpected?: () => CallToolResult;
}

/**
 * Registers a tool that builds its own `CallToolResult` (with `structuredOk`
 * or `toolError`). Anything `run` throws is reported to `onUnexpected` and
 * reaches the caller only as `unexpected`, never as its own message.
 */
export function registerStructuredTool<Input extends z.ZodTypeAny>(
  server: McpServer,
  spec: StructuredToolSpec<Input>,
  run: (args: z.infer<Input>, extra: ToolCallExtra) => Promise<CallToolResult>,
  options: StructuredToolOptions,
): void {
  registerTypedTool(
    server,
    spec.name,
    {
      title: spec.title,
      description: spec.description,
      inputSchema: spec.input,
      outputSchema: spec.output,
      annotations: toolAnnotations(spec.behaviour),
    },
    async (args, extra) => {
      try {
        return await run(args, extra);
      } catch (error) {
        options.onUnexpected(error, spec.name);
        return options.unexpected?.() ?? toolError(UNEXPECTED_FAILURE);
      }
    },
  );
}
