import { afterEach } from "bun:test";
import { MCP_TRANSPORT, type McpServer, serve } from "@anbase/mcp/server";
import type { Module } from "@anbase/scaffold";
import {
  Client,
  InMemoryTransport,
  type VersionNegotiationMode,
} from "@modelcontextprotocol/client";
import { z } from "zod";
import { CLI_COMMAND } from "../../src/contract/commands";
import { type McpSettings, mcpSettingsOf } from "../../src/mcp/config";
import type { EnvelopeDocument } from "../../src/mcp/execute";
import type { AnyOperation } from "../../src/mcp/operations";
import { createProjectServer } from "../../src/mcp/serve";
import type { ToolContext } from "../../src/mcp/tools";

export function settingsFor(
  projectDir: string,
  env: Record<string, string> = {},
  readOnly = false,
): McpSettings {
  return mcpSettingsOf({ cwd: projectDir, readOnly }, env, projectDir);
}

export const MODERN_REVISION = "2026-07-28";
const PINNED_MODERN: VersionNegotiationMode = { pin: MODERN_REVISION };

interface Connection {
  /** The client's half of the pair; closing it ends the serve. */
  transport: InMemoryTransport;
  served: Promise<void>;
}

const connections: Connection[] = [];

/** Every file that connects a client closes it after each test; a serve that failed fails the test here. */
afterEach(async () => {
  const open = connections.splice(0);
  for (const { transport } of open) await transport.close();
  await Promise.all(open.map(({ served }) => served));
});

/**
 * A client served in memory through `serve`, as `anbase mcp` serves stdio,
 * speaking MCP 2026-07-28 unless `mode` says otherwise.
 */
export async function connectClient(
  server: McpServer,
  mode: VersionNegotiationMode = PINNED_MODERN,
): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  connections.push({
    transport: clientSide,
    served: serve(MCP_TRANSPORT.stdio, () => server, {
      principal: "test",
      transport: serverSide,
    }),
  });
  const client = new Client(
    { name: "test", version: "0.0.0" },
    { versionNegotiation: { mode } },
  );
  await client.connect(clientSide);
  return client;
}

/** A client connected in memory, with the tool list read as a real client does (callTool then checks output schemas). */
export async function clientFor(
  settings: McpSettings,
  overrides: Partial<ToolContext> = {},
  operations?: readonly AnyOperation[],
  mode: VersionNegotiationMode = PINNED_MODERN,
): Promise<Client> {
  const server = createProjectServer(settings, {
    context: overrides,
    operations,
  });
  const client = await connectClient(server, mode);
  await client.listTools();
  return client;
}

const STRUCTURED = z
  .object({
    v: z.number().optional(),
    ok: z.boolean(),
    command: z.string().optional(),
    cli: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        reason: z.string().optional(),
        next: z
          .array(
            z.object({
              tool: z.string().optional(),
              command: z.string().optional(),
              arguments: z.record(z.string(), z.unknown()).optional(),
            }),
          )
          .optional(),
      })
      .optional(),
  })
  .passthrough();

export type Structured = z.infer<typeof STRUCTURED>;

const NOT_STRUCTURED: Structured = { ok: false };

export interface Called {
  isError: boolean;
  structured: Structured;
  text: string;
}

export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<Called> {
  const result = await client.callTool({ name, arguments: args });
  const first = result.content[0];
  return {
    isError: result.isError === true,
    structured:
      STRUCTURED.safeParse(result.structuredContent).data ?? NOT_STRUCTURED,
    text: first?.type === "text" ? first.text : "",
  };
}

export const PLAN: EnvelopeDocument = {
  v: 1,
  ok: true,
  command: CLI_COMMAND.remove,
  data: { files: [{ path: "a.ts", change: "delete" }] },
};

/** A command runner that records every argv: previews answer `plan()`, applies `{ applied: true }`. */
export function recordingRun(plan: () => EnvelopeDocument = () => PLAN) {
  const runs: string[][] = [];
  const run = async (argv: readonly string[]): Promise<EnvelopeDocument> => {
    runs.push([...argv]);
    if (argv.includes("--dry-run")) return plan();
    return {
      v: 1,
      ok: true,
      command: CLI_COMMAND.remove,
      data: { applied: true },
    };
  };
  return { runs, run };
}

/** A module declaring `mcpOperations`, as a third-party package would. */
export function moduleWith(id: string, mcpOperations: unknown): Module {
  const module: Module = {
    id,
    name: id,
    description: "x",
    category: "devops",
    version: "0.0.1",
    apply: async () => {},
  };
  return Object.assign(module, { mcpOperations });
}
