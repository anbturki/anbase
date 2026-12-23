import type { Logger } from "@anbase/logger";
import type {
  CallToolResult,
  PerRequestResponseMode,
  ServerNotifier,
} from "@modelcontextprotocol/server";
import type { LegacyOpening } from "../legacy";
import type { McpServerInfo } from "../mcp-server";
import type { McpCallOutcome } from "./outcomes";
import type { McpTool } from "./tool";

/** What `onCall` hears about each tool call. */
export interface McpToolCall<Principal> {
  principal: Principal;
  tool: string;
  outcome: McpCallOutcome;
  /** The code the caller saw; absent on `ok`. */
  code?: string;
  durationMs: number;
}

export interface TooLargeDetails {
  tool: string;
  bytes: number;
  maxBytes: number;
}

/**
 * Who a request acts for. Return the principal; null or undefined for "no
 * credentials or bad ones" (answered by `unauthenticated`); or a `Response`
 * to answer with as it is (an RFC 9728 challenge from `@anbase/auth`'s
 * guard). A principal must not itself be a `Response`.
 */
export type McpAuthenticate<Principal> = (
  request: Request,
) =>
  | Principal
  | Response
  | null
  | undefined
  | Promise<Principal | Response | null | undefined>;

/** A request check that refuses with a `Response`, or returns undefined to go on. */
export type McpRequestCheck = (
  request: Request,
) => Response | undefined | Promise<Response | undefined>;

export interface McpEndpointConfig<Principal> {
  info: McpServerInfo;
  authenticate: McpAuthenticate<Principal>;
  /** The tools this principal may see and call; built per request, so keep it cheap. */
  tools: (
    principal: Principal,
  ) => readonly McpTool<Principal>[] | Promise<readonly McpTool<Principal>[]>;
  logger: Logger;
  /** Called after every tool call; a throw is logged, never shown to the caller. */
  onCall?: (call: McpToolCall<Principal>) => void | Promise<void>;
  /** Largest serialised tool result, in bytes: a positive whole number. Default: `MCP_ENDPOINT_DEFAULTS.maxResultBytes`. */
  maxResultBytes?: number;
  /** The result sent instead of one over the cap; a throw falls back to the default. Default: a `RESULT_TOO_LARGE` error. */
  tooLarge?: (details: TooLargeDetails) => CallToolResult;
  /** The answer when `authenticate` returns null or undefined. Default: 401 with `WWW-Authenticate: Bearer`. */
  unauthenticated?: (request: Request) => Response | Promise<Response>;
  /** The answer when `authenticate` throws. Default: a client-safe `AppError` keeps its status and code, anything else is logged and answered 500 `INTERNAL`. */
  authenticateFailed?: (
    error: unknown,
    request: Request,
  ) => Response | Promise<Response>;
  /** Hostnames besides the request's own a browser `Origin` may name. Default: none. */
  allowedOriginHosts?: readonly string[];
  /** Replaces the `Origin` check. */
  checkOrigin?: McpRequestCheck;
  /**
   * Hostnames the `Host` header may name; any other is refused 403. Set it
   * where DNS rebinding matters (a server bound to localhost or a private
   * network). Default: none, no `Host` check.
   */
  allowedHosts?: readonly string[];
  /** 2025-era clients: `serve` (stateless, one request at a time) or `reject`. Default: `serve`. */
  legacy?: LegacyOpening;
  /** The SDK's response shaping; `json` drops progress notifications. Default: the SDK's (`auto`). */
  responseMode?: PerRequestResponseMode;
  /** Largest request body the SDK reads, in bytes. Default: the SDK's (4 MiB). */
  maxRequestBodySize?: number;
  /** SSE keep-alive interval in ms, `0` off. Default: the SDK's (15000). */
  keepAliveMs?: number;
  /** Errors outside any tool call (a malformed request, a refused protocol version). Default: logged at warn. */
  onTransportError?: (error: Error) => void;
}

export interface McpEndpoint {
  /** Answers one HTTP request to the endpoint, whatever its path. */
  fetch: (request: Request) => Promise<Response>;
  /** Tells clients holding a `subscriptions/listen` stream that tool lists changed. */
  notify: ServerNotifier;
  /** Ends in-flight exchanges and refuses later requests. */
  close: () => Promise<void>;
}
