import { LEGACY_OPENING } from "../legacy";

const NO_HOSTS: readonly string[] = [];

/** The defaults `createMcpEndpoint` and its adapters fill in for an option left out. */
export const MCP_ENDPOINT_DEFAULTS = {
  /** A quarter MiB of serialised result: well past what a model reads in one turn, short of a runaway dump. */
  maxResultBytes: 262_144,
  legacy: LEGACY_OPENING.serve,
  /** Hostnames besides the request's own whose browser `Origin` is let through. */
  allowedOriginHosts: NO_HOSTS,
  /** Hostnames the `Host` header may name; empty means no `Host` check. */
  allowedHosts: NO_HOSTS,
  /** Where the fetch handler and the Elysia plugin answer. */
  path: "/mcp",
  /** The Elysia plugin's name, which Elysia deduplicates plugins by; the path is appended. */
  pluginName: "anbase-mcp",
} as const;
