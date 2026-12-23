import { type Readable, Writable } from "node:stream";
import type { McpServer, Transport } from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio as serveSdkStdio,
} from "@modelcontextprotocol/server/stdio";
import { LEGACY_OPENING, type LegacyOpening } from "./legacy";

export type { McpServer, Transport } from "@modelcontextprotocol/server";
export {
  LEGACY_OPENING,
  LEGACY_OPENINGS,
  type LegacyOpening,
} from "./legacy";
export {
  createMcpServer,
  type McpServerInfo,
} from "./mcp-server";
export {
  ResourceNotFoundError,
  resourceNotFound,
} from "./resource-not-found";

/**
 * Builds the server one caller sees. Every transport takes one: stdio calls
 * it once per connection, for the local principal; a request-per-call
 * transport calls it per request, so the tool list can depend on who is asking.
 */
export type McpServerFactory<Principal> = (
  principal: Principal,
) => McpServer | Promise<McpServer>;

/** The transports `serve()` dispatches over; Streamable HTTP is `createMcpEndpoint` in `@anbase/mcp/http`. */
export const MCP_TRANSPORTS = ["stdio"] as const;
export type McpTransport = (typeof MCP_TRANSPORTS)[number];
export const MCP_TRANSPORT = {
  stdio: "stdio",
} as const satisfies Record<McpTransport, McpTransport>;

export const MCP_SERVE_DEFAULTS = {
  legacy: LEGACY_OPENING.serve,
} as const satisfies { legacy: LegacyOpening };

/** Each transport's options; a new transport adds its entry here and one case in `serve`. */
export interface TransportOptions<Principal> {
  stdio: StdioOptions<Principal>;
}

export interface StdioOptions<Principal> {
  principal: Principal;
  stdin?: Readable;
  /** Where protocol messages go. Default: fd 1 through the `process.stdout.write` in place when `serveStdio` started. */
  stdout?: Writable;
  /** Replaces the stdin/stdout pipe (a socket, or one half of an in-memory pair); serving ends when it closes. */
  transport?: Transport;
  /** Default: `MCP_SERVE_DEFAULTS.legacy`. */
  legacy?: LegacyOpening;
  /** Receives errors outside any request (an unreadable frame, a refused 2025-era opening, a failed write). Default: none. */
  onError?: (error: Error) => void;
  /** How many `subscriptions/listen` streams one connection may hold. Default: the SDK's (1024). */
  maxSubscriptions?: number;
}

/**
 * Protocol bytes keep going to stdout even when other code repoints
 * `process.stdout.write` (to keep a command's own output off the protocol).
 */
function pinnedStdout(): Writable {
  const write = process.stdout.write.bind(process.stdout);
  return new Writable({
    write(chunk: Buffer, _encoding, done) {
      write(chunk, (error) => done(error ?? null));
    },
  });
}

/** Must run right after the SDK installs its own `onclose`, which it keeps calling. */
function closed(transport: Transport): Promise<void> {
  const sdkOnClose = transport.onclose;
  return new Promise((resolve) => {
    transport.onclose = () => {
      sdkOnClose?.();
      resolve();
    };
  });
}

/**
 * Serves one client until its input ends, on MCP 2026-07-28 and, unless
 * `legacy` is `reject`, the 2025-era protocol: the client's opening picks the
 * era, and one server from `factory` serves the whole connection. The SDK
 * builds that server on the first message; if `factory` throws, the
 * connection closes and this rejects with that error.
 */
export async function serveStdio<Principal>(
  factory: McpServerFactory<Principal>,
  options: StdioOptions<Principal>,
): Promise<void> {
  const transport =
    options.transport ??
    new StdioServerTransport(
      options.stdin ?? process.stdin,
      options.stdout ?? pinnedStdout(),
    );
  let failure: { error: unknown } | undefined;
  const build = async () => {
    try {
      return await factory(options.principal);
    } catch (error) {
      failure ??= { error };
      void handle.close();
      throw error;
    }
  };
  const handle = serveSdkStdio(build, {
    transport,
    legacy: options.legacy ?? MCP_SERVE_DEFAULTS.legacy,
    onerror: (error) => {
      if (failure === undefined) options.onError?.(error);
    },
    maxSubscriptions: options.maxSubscriptions,
  });
  await closed(transport);
  await handle.close();
  if (failure !== undefined) throw failure.error;
}

/** Serves `factory`'s server over `transport`; the transport is data the caller picks. */
export async function serve<Principal, T extends McpTransport>(
  transport: T,
  factory: McpServerFactory<Principal>,
  options: TransportOptions<Principal>[T],
): Promise<void> {
  switch (transport) {
    case MCP_TRANSPORT.stdio:
      return await serveStdio(factory, options);
  }
}
