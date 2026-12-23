import { Client, type ClientOptions } from "@modelcontextprotocol/client";

export const MODERN_REVISION = "2026-07-28";

const PINNED_MODERN: ClientOptions = {
  versionNegotiation: { mode: { pin: MODERN_REVISION } },
};

/** A client that speaks only MCP 2026-07-28, so a server stuck on the 2025-era protocol fails to connect. */
export function modernClient(name: string): Client {
  return new Client({ name, version: "0.0.0" }, PINNED_MODERN);
}
