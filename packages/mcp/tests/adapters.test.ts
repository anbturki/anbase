import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { z } from "zod";
import { TOOL_EFFECT } from "../src/annotations";
import { mcpElysiaPlugin } from "../src/elysia";
import {
  createMcpEndpoint,
  MCP_ENDPOINT_DEFAULTS,
  type McpEndpoint,
  mcpFetchHandler,
  mcpTool,
  type ToolCallContext,
} from "../src/http";
import {
  capturingLogger,
  ERAS,
  httpClient,
  textPayload,
} from "./endpoint-support";

const echo = mcpTool(
  {
    name: "echo",
    title: "Echo",
    description: "Says who called.",
    input: z.object({ text: z.string() }),
    behaviour: { effect: TOOL_EFFECT.read },
  },
  (args, call: ToolCallContext<string>) => `${call.principal}: ${args.text}`,
);

function endpoint(): McpEndpoint {
  return createMcpEndpoint<string>({
    info: { name: "adapters", version: "0.0.0" },
    authenticate: (request) =>
      request.headers.get("authorization") === "Bearer t" ? "alice" : null,
    tools: () => [echo],
    logger: capturingLogger().logger,
  });
}

describe("fetch-handler", () => {
  test("answers on the default path, 404 elsewhere", async () => {
    const handler = mcpFetchHandler(endpoint());
    const client = await httpClient(handler.fetch, { token: "t" });
    const result = await client.callTool({
      name: "echo",
      arguments: { text: "hi" },
    });
    expect(textPayload(result)).toBe("alice: hi");
    const other = await handler.fetch(new Request("http://localhost/other"));
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({
      error: { code: "not_found", message: expect.any(String) },
    });
    expect(MCP_ENDPOINT_DEFAULTS.path).toBe("/mcp");
  });

  test("path and notFound are options", async () => {
    const handler = mcpFetchHandler(endpoint(), {
      path: "/agents/mcp",
      notFound: () => new Response("nope", { status: 410 }),
    });
    const client = await httpClient(handler.fetch, {
      token: "t",
      url: "http://localhost/agents/mcp",
    });
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([
      "echo",
    ]);
    const old = await handler.fetch(new Request("http://localhost/mcp"));
    expect(old.status).toBe(410);
  });
});

const servers: { stop: (force?: boolean) => unknown }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

describe.each(ERAS)("elysia-plugin over MCP %s", (_era, mode) => {
  test("mounts at the path option without parsing the body", async () => {
    const app = new Elysia()
      .use(mcpElysiaPlugin(endpoint(), { path: "/tools/mcp" }))
      .get("/healthz", () => ({ status: "ok" }));
    const client = await httpClient((request) => app.handle(request), {
      token: "t",
      url: "http://localhost/tools/mcp",
      mode,
    });
    const result = await client.callTool({
      name: "echo",
      arguments: { text: "via elysia" },
    });
    expect(textPayload(result)).toBe("alice: via elysia");
    const health = await app.handle(new Request("http://localhost/healthz"));
    expect(await health.json()).toEqual({ status: "ok" });
  });

  test("serves real MCP traffic over a socket", async () => {
    const app = new Elysia().use(mcpElysiaPlugin(endpoint()));
    const server = Bun.serve({
      port: 0,
      fetch: (request) => app.handle(request),
    });
    servers.push(server);
    const url = `http://127.0.0.1:${server.port}${MCP_ENDPOINT_DEFAULTS.path}`;
    const client = await httpClient((request) => fetch(request), {
      token: "t",
      url,
      mode,
    });
    const result = await client.callTool({
      name: "echo",
      arguments: { text: "over the wire" },
    });
    expect(textPayload(result)).toBe("alice: over the wire");
    const refused = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(refused.status).toBe(401);
  });
});
