import { afterEach, describe, expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { createLogger } from "@anbase/logger";
import {
  Client,
  InMemoryTransport,
  type VersionNegotiationMode,
} from "@modelcontextprotocol/client";
import { z } from "zod";
import {
  defineTool,
  registerStructuredTool,
  structuredOk,
  TOOL_EFFECT,
  toolAnnotations,
  toolError,
} from "../src/index";
import { INTERNAL_FAILURE_CODE } from "../src/result";
import {
  createMcpServer,
  LEGACY_OPENING,
  type LegacyOpening,
  MCP_TRANSPORT,
  type McpServer,
  type McpServerFactory,
  serve,
} from "../src/server";

const INFO = {
  name: "test",
  version: "0.0.0",
  instructions: "Start with ping.",
};

const MODERN_REVISION = "2026-07-28";
const PINNED_MODERN: VersionNegotiationMode = { pin: MODERN_REVISION };

interface Served {
  client: Client;
  /** The client's half of the pair; closing it ends the serve. */
  transport: InMemoryTransport;
  served: Promise<void>;
}

const opened: Served[] = [];

afterEach(async () => {
  const connections = opened.splice(0);
  for (const { transport } of connections) await transport.close();
  await Promise.all(connections.map((connection) => connection.served));
});

/** A client and the in-memory pair it connects over, its server half served through `serve` as `anbase mcp` serves stdio. */
function served(
  factory: McpServerFactory<string>,
  mode: VersionNegotiationMode = PINNED_MODERN,
  options: { legacy?: LegacyOpening; onError?: (error: Error) => void } = {},
): Served {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const connection: Served = {
    client: new Client(
      { name: "client", version: "0.0.0" },
      { versionNegotiation: { mode } },
    ),
    transport: clientSide,
    served: serve(MCP_TRANSPORT.stdio, factory, {
      principal: "local",
      transport: serverSide,
      ...options,
    }),
  };
  opened.push(connection);
  return connection;
}

/** A connected client, speaking 2026-07-28 unless told otherwise. */
async function connected(
  server: McpServer,
  mode: VersionNegotiationMode = PINNED_MODERN,
  legacy: LegacyOpening = LEGACY_OPENING.serve,
): Promise<Client> {
  const { client, transport } = served(() => server, mode, { legacy });
  await client.connect(transport);
  return client;
}

describe("toolAnnotations", () => {
  test("sets every hint, so a read tool is not taken for a destructive one", () => {
    expect(toolAnnotations({ effect: TOOL_EFFECT.read })).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(
      toolAnnotations({ effect: TOOL_EFFECT.destructive, openWorld: true }),
    ).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
  });
});

describe("defineTool with an object output", () => {
  test("advertises the output schema and annotations, and returns structuredContent", async () => {
    const server = createMcpServer(INFO);
    defineTool(
      server,
      createLogger({ name: "test", level: "silent" }),
      {
        name: "ping",
        title: "Ping",
        description: "Answers pong",
        input: z.object({}),
        output: z.object({ reply: z.string() }),
        behaviour: { effect: TOOL_EFFECT.read },
      },
      () => {},
      () => ({ reply: "pong" }),
    );
    const client = await connected(server);
    expect(client.getInstructions()).toBe(INFO.instructions);
    const { tools } = await client.listTools();
    expect(tools[0]?.outputSchema?.properties).toHaveProperty("reply");
    expect(tools[0]?.annotations?.readOnlyHint).toBe(true);
    const result = await client.callTool({ name: "ping", arguments: {} });
    expect(result.structuredContent).toEqual({ reply: "pong" });
  });
});

describe("defineTool with structured: false", () => {
  test("keeps the text-only result and advertises no output schema", async () => {
    const server = createMcpServer(INFO);
    defineTool(
      server,
      createLogger({ name: "test", level: "silent" }),
      {
        name: "ping",
        title: "Ping",
        description: "Answers pong",
        input: z.object({}),
        output: z.object({ reply: z.string() }),
        structured: false,
      },
      () => {},
      () => ({ reply: "pong" }),
    );
    const client = await connected(server);
    const { tools } = await client.listTools();
    expect(tools[0]?.outputSchema).toBeUndefined();
    const result = await client.callTool({ name: "ping", arguments: {} });
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ reply: "pong" }, null, 2) },
    ]);
  });
});

describe("registerStructuredTool", () => {
  function register(server: McpServer, seen: unknown[]) {
    registerStructuredTool(
      server,
      {
        name: "run",
        title: "Run",
        description: "Runs",
        input: z.object({ mode: z.enum(["ok", "refuse", "throw"]) }),
        output: z.object({ ok: z.boolean() }).passthrough(),
        behaviour: { effect: TOOL_EFFECT.write },
      },
      async ({ mode }) => {
        if (mode === "throw") throw new Error("secret path /srv/x");
        if (mode === "refuse") {
          return toolError({
            code: "NOT_READY",
            message: "Not ready",
            next: [{ tool: "run", arguments: { mode: "ok" }, when: "retry" }],
          });
        }
        return structuredOk({ ok: true });
      },
      { onUnexpected: (error) => seen.push(error) },
    );
  }

  test("passes a coded refusal through with its next step", async () => {
    const server = createMcpServer(INFO);
    register(server, []);
    const client = await connected(server);
    const result = await client.callTool({
      name: "run",
      arguments: { mode: "refuse" },
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      ok: false,
      error: {
        code: "NOT_READY",
        message: "Not ready",
        next: [{ tool: "run", arguments: { mode: "ok" }, when: "retry" }],
      },
    });
  });

  test("hides a thrown error's message and reports it to onUnexpected", async () => {
    const seen: unknown[] = [];
    const server = createMcpServer(INFO);
    register(server, seen);
    const client = await connected(server);
    const result = await client.callTool({
      name: "run",
      arguments: { mode: "throw" },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("/srv/x");
    expect(result.structuredContent).toEqual({
      ok: false,
      error: {
        code: INTERNAL_FAILURE_CODE,
        message: "The operation could not be completed.",
      },
    });
    expect(seen).toHaveLength(1);
  });
});

describe("protocol era", () => {
  test("a client pinned to 2026-07-28 is served on it", async () => {
    const client = await connected(createMcpServer(INFO));
    expect(client.getProtocolEra()).toBe("modern");
    expect(client.getNegotiatedProtocolVersion()).toBe(MODERN_REVISION);
    expect(client.getInstructions()).toBe(INFO.instructions);
  });

  test("a negotiating client lands on 2026-07-28", async () => {
    const client = await connected(createMcpServer(INFO), "auto");
    expect(client.getNegotiatedProtocolVersion()).toBe(MODERN_REVISION);
  });

  test("a 2025-era client is still served by default", async () => {
    const client = await connected(createMcpServer(INFO), "legacy");
    expect(client.getProtocolEra()).toBe("legacy");
    expect(client.getNegotiatedProtocolVersion()).not.toBe(MODERN_REVISION);
  });

  test("legacy reject refuses a 2025-era client", async () => {
    const opening = connected(
      createMcpServer(INFO),
      "legacy",
      LEGACY_OPENING.reject,
    );
    await expect(opening).rejects.toThrow();
  });
});

describe("serve failures", () => {
  test("a factory that throws closes the connection and rejects serve with its error", async () => {
    const connection = served(() => {
      throw new Error("bad settings");
    });
    opened.splice(opened.indexOf(connection), 1);
    const outcome = connection.served.then(
      () => undefined,
      (error: unknown) => error,
    );
    await expect(
      connection.client.connect(connection.transport),
    ).rejects.toThrow();
    expect(await outcome).toEqual(new Error("bad settings"));
  });

  test("onError hears a refused 2025-era opening", async () => {
    const errors: Error[] = [];
    const connection = served(() => createMcpServer(INFO), "legacy", {
      legacy: LEGACY_OPENING.reject,
      onError: (error) => errors.push(error),
    });
    await expect(
      connection.client.connect(connection.transport),
    ).rejects.toThrow();
    expect(errors.map((error) => error.message).join("\n")).toContain(
      "2025-era",
    );
  });
});

describe("cancellation", () => {
  test("a tool's signal aborts when the client cancels the call", async () => {
    const server = createMcpServer(INFO);
    const running = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<boolean>();
    registerStructuredTool(
      server,
      {
        name: "wait",
        title: "Wait",
        description: "Waits for its signal",
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        behaviour: { effect: TOOL_EFFECT.read },
      },
      (_args, extra) =>
        new Promise((done) => {
          running.resolve();
          extra.signal.addEventListener("abort", () => {
            aborted.resolve(extra.signal.aborted);
            done(structuredOk({ ok: true }));
          });
        }),
      { onUnexpected: () => {} },
    );
    const client = await connected(server);
    const controller = new AbortController();
    const call = client.callTool(
      { name: "wait", arguments: {} },
      { signal: controller.signal },
    );
    await running.promise;
    controller.abort();
    await expect(call).rejects.toThrow();
    expect(await aborted.promise).toBe(true);
  });
});

describe("serveStdio", () => {
  test("keeps answering on the stdout in place when it started, after process.stdout.write moves, and ends with stdin", async () => {
    const stdin = new PassThrough();
    const lines: string[] = [];
    const { write } = process.stdout;
    process.stdout.write = ((chunk: string | Uint8Array, done?: () => void) => {
      lines.push(chunk.toString());
      done?.();
      return true;
    }) as typeof process.stdout.write;
    let served: Promise<void>;
    try {
      served = serve(MCP_TRANSPORT.stdio, () => createMcpServer(INFO), {
        principal: "local",
        stdin,
      });
      process.stdout.write = (() => true) as typeof process.stdout.write;
      stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "raw", version: "0" },
          },
        })}\n`,
      );
      await Bun.sleep(50);
    } finally {
      process.stdout.write = write;
    }
    stdin.end();
    await served;
    const reply = JSON.parse(lines.join("").trim()) as {
      result: { serverInfo: { name: string }; instructions: string };
    };
    expect(reply.result.serverInfo.name).toBe("test");
    expect(reply.result.instructions).toBe(INFO.instructions);
  });
});
