import { describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { defineTool } from "../src/define-tool";
import { INTERNAL_FAILURE_CODE } from "../src/result";

interface RegisteredTool {
  name: string;
  config: { title: string; description: string; inputSchema: z.ZodTypeAny };
  callback: (args: unknown, ctx: CallContext) => Promise<CallToolResult>;
}

/** The part of the SDK's per-request context a tool callback reads. */
interface CallContext {
  mcpReq: { signal: AbortSignal };
}

const CALL_CONTEXT: CallContext = {
  mcpReq: { signal: new AbortController().signal },
};

function fakeServer() {
  const registered: RegisteredTool[] = [];
  const server = {
    registerTool: (
      name: string,
      config: RegisteredTool["config"],
      callback: RegisteredTool["callback"],
    ) => {
      registered.push({ name, config, callback });
    },
  };
  return { server: server as unknown as McpServer, registered };
}

function silentLogger() {
  return createLogger({ name: "test", level: "silent" });
}

describe("defineTool", () => {
  test("registers a tool under the given name with title and description", () => {
    const { server, registered } = fakeServer();
    defineTool(
      server,
      silentLogger(),
      {
        name: "greet",
        title: "Greet",
        description: "Says hello",
        input: z.object({ name: z.string() }),
      },
      () => {},
      () => "hi",
    );
    expect(registered).toHaveLength(1);
    expect(registered[0]?.name).toBe("greet");
    expect(registered[0]?.config.title).toBe("Greet");
    expect(registered[0]?.config.description).toBe("Says hello");
  });

  test("runs authorize then run, and returns the run result through ok()", async () => {
    const { server, registered } = fakeServer();
    const calls: string[] = [];
    defineTool(
      server,
      silentLogger(),
      {
        name: "greet",
        title: "Greet",
        description: "Says hello",
        input: z.object({ name: z.string() }),
      },
      (args) => {
        calls.push(`authorize:${args.name}`);
      },
      (args) => {
        calls.push(`run:${args.name}`);
        return { greeting: `hello ${args.name}` };
      },
    );
    const result = await registered[0]?.callback({ name: "ada" }, CALL_CONTEXT);
    expect(calls).toEqual(["authorize:ada", "run:ada"]);
    expect(result?.isError).toBeUndefined();
    expect(result?.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({ greeting: "hello ada" }, null, 2),
      },
    ]);
  });

  test("parses the run result through the output schema when given", async () => {
    const { server, registered } = fakeServer();
    defineTool(
      server,
      silentLogger(),
      {
        name: "greet",
        title: "Greet",
        description: "Says hello",
        input: z.object({ name: z.string() }),
        output: z.object({ greeting: z.string() }),
      },
      () => {},
      () => ({ greeting: "hello ada", extra: "dropped" }),
    );
    const result = await registered[0]?.callback({ name: "ada" }, CALL_CONTEXT);
    expect(result?.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({ greeting: "hello ada" }, null, 2),
      },
    ]);
  });

  test("masks a run result that fails to match the output schema", async () => {
    const { server, registered } = fakeServer();
    defineTool(
      server,
      silentLogger(),
      {
        name: "greet",
        title: "Greet",
        description: "Says hello",
        input: z.object({ name: z.string() }),
        output: z.object({ greeting: z.string() }),
      },
      () => {},
      () => ({ wrongShape: true }),
    );
    const result = await registered[0]?.callback({ name: "ada" }, CALL_CONTEXT);
    expect(result?.isError).toBe(true);
    expect(result?.content).toEqual([
      {
        type: "text",
        text: JSON.stringify(
          {
            error: "The operation could not be completed.",
            code: INTERNAL_FAILURE_CODE,
          },
          null,
          2,
        ),
      },
    ]);
  });
});
