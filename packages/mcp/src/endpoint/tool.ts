import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { registerTypedTool } from "../sdk-register";
import { prepareTool, type ToolSpec } from "../tool-registration";
import { checkedMaxResultBytes } from "./max-result-bytes";

/** What a tool's `run` and `authorize` get besides the arguments. */
export interface ToolCallContext<Principal> {
  principal: Principal;
  /** Aborts when the client cancels the call or disconnects. */
  signal: AbortSignal;
}

/** One call as the endpoint runs it: guarded, size-checked and reported. */
export interface ToolInvocation {
  tool: string;
  maxResultBytes?: number;
  authorize: () => void | Promise<void>;
  produce: () => Promise<unknown>;
  present: (value: unknown) => CallToolResult;
}

/** What the endpoint hands each tool when it builds a principal's server. */
export interface ToolServing<Principal> {
  principal: Principal;
  invoke: (invocation: ToolInvocation) => Promise<CallToolResult>;
}

/** A tool a principal can be given; build one with `mcpTool`. */
export interface McpTool<Principal> {
  readonly name: string;
  register: (server: McpServer, serving: ToolServing<Principal>) => void;
}

export interface McpToolOptions<Principal, Input extends z.ZodTypeAny> {
  /** Runs before `run`; throw an `AppError` below 500 to refuse with its code. Default: allow. */
  authorize?: (
    args: z.infer<Input>,
    call: ToolCallContext<Principal>,
  ) => void | Promise<void>;
  /** This tool's result cap in bytes, in place of the endpoint's `maxResultBytes`: higher or lower, a positive whole number. */
  maxResultBytes?: number;
}

/**
 * A tool for `createMcpEndpoint`'s `tools(principal)`: the same `ToolSpec`
 * `defineTool` takes (annotations from `behaviour`, `output` as the output
 * schema), with `run` given the principal the request authenticated as.
 */
export function mcpTool<
  Principal,
  Input extends z.ZodTypeAny,
  Output extends z.ZodTypeAny | undefined = undefined,
>(
  spec: ToolSpec<Input, Output>,
  run: (
    args: z.infer<Input>,
    call: ToolCallContext<Principal>,
  ) => Promise<unknown> | unknown,
  options: McpToolOptions<Principal, Input> = {},
): McpTool<Principal> {
  const prepared = prepareTool(spec);
  const maxResultBytes =
    options.maxResultBytes === undefined
      ? undefined
      : checkedMaxResultBytes(
          options.maxResultBytes,
          `${spec.name}: maxResultBytes`,
        );
  return {
    name: spec.name,
    register(server, serving) {
      registerTypedTool(server, spec.name, prepared.config, (args, extra) => {
        const call = { principal: serving.principal, signal: extra.signal };
        return serving.invoke({
          tool: spec.name,
          maxResultBytes,
          authorize: () => options.authorize?.(args, call),
          produce: async () => prepared.check(await run(args, call)),
          present: prepared.present,
        });
      });
    },
  };
}
