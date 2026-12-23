import "./web-streams";
import { createLogger } from "@anbase/logger";
import {
  Client,
  StreamableHTTPClientTransport,
  type VersionNegotiationMode,
} from "@modelcontextprotocol/client";

export const ENDPOINT_URL = "http://localhost/mcp";
export const MODERN: VersionNegotiationMode = { pin: "2026-07-28" };
export const LEGACY: VersionNegotiationMode = "legacy";
export const ERAS = [
  ["2026-07-28", MODERN],
  ["2025-era", LEGACY],
] as const;

export function capturingLogger() {
  const lines: string[] = [];
  const logger = createLogger({
    name: "endpoint-test",
    destination: { write: (chunk: string) => lines.push(chunk) },
  });
  return { logger, lines };
}

/**
 * The repo's test preload installs happy-dom, whose AbortSignal Bun's own
 * Request refuses; a test exchange is never aborted, so the signal is left out.
 */
function requestWithoutSignal(url: string | URL, init?: RequestInit): Request {
  const { signal: _signal, ...rest } = init ?? {};
  return new Request(url, rest);
}

export type Serve = (request: Request) => Promise<Response>;

/** A real SDK client whose HTTP requests go to `serve` in process (or over the network, when `serve` is fetch). */
export async function httpClient(
  serve: Serve,
  options: {
    url?: string;
    token?: string;
    mode?: VersionNegotiationMode;
  } = {},
): Promise<Client> {
  const headers: Record<string, string> = {};
  if (options.token !== undefined) {
    headers.authorization = `Bearer ${options.token}`;
  }
  const transport = new StreamableHTTPClientTransport(
    new URL(options.url ?? ENDPOINT_URL),
    {
      requestInit: { headers },
      fetch: (url, init) => serve(requestWithoutSignal(url, init)),
    },
  );
  const client = new Client(
    { name: "client", version: "0.0.0" },
    { versionNegotiation: { mode: options.mode ?? MODERN } },
  );
  await client.connect(transport);
  return client;
}

/** The first text block of a tool result, parsed. */
export function textPayload(result: { content?: unknown }): unknown {
  const blocks = Array.isArray(result.content) ? result.content : [];
  const first: unknown = blocks[0];
  if (typeof first !== "object" || first === null || !("text" in first)) {
    throw new Error("result has no text block");
  }
  return JSON.parse(String(first.text));
}
