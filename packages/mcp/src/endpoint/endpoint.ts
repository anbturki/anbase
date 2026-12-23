import {
  type AuthInfo,
  type CallToolResult,
  createMcpHandler,
  type McpRequestContext,
} from "@modelcontextprotocol/server";
import { HTTP_LEGACY } from "../legacy";
import { createMcpServer } from "../mcp-server";
import { fail } from "../result";
import { type GuardedCall, guardedCall } from "../run-guarded";
import type {
  McpEndpoint,
  McpEndpointConfig,
  McpRequestCheck,
  McpToolCall,
  TooLargeDetails,
} from "./config";
import { MCP_ENDPOINT_DEFAULTS } from "./defaults";
import { checkedMaxResultBytes } from "./max-result-bytes";
import {
  MCP_CALL_OUTCOME,
  type McpCallOutcome,
  RESULT_TOO_LARGE_CODE,
} from "./outcomes";
import {
  authenticateFailedResponse,
  hostAllowlist,
  sameHostOrigin,
  unauthenticatedResponse,
} from "./responses";
import type { ToolInvocation, ToolServing } from "./tool";

export type {
  McpAuthenticate,
  McpEndpoint,
  McpEndpointConfig,
  McpRequestCheck,
  McpToolCall,
  TooLargeDetails,
} from "./config";

interface Sized {
  result: CallToolResult;
  outcome: McpCallOutcome;
  code?: string;
}

interface Authenticated<Principal> {
  principal: Principal;
}

function resultBytes(result: CallToolResult): number {
  return new TextEncoder().encode(JSON.stringify(result)).byteLength;
}

function defaultTooLarge(details: TooLargeDetails): CallToolResult {
  return fail(
    `The result is ${details.bytes} bytes, over this server's ${details.maxBytes}-byte limit. Ask for less (a narrower filter, a smaller page) and call again.`,
    RESULT_TOO_LARGE_CODE,
  );
}

/** The checks run before `authenticate`, in order: the `Host` allowlist when set, then the `Origin` check. */
function requestChecks<Principal>(
  config: McpEndpointConfig<Principal>,
): McpRequestCheck[] {
  const allowedHosts =
    config.allowedHosts ?? MCP_ENDPOINT_DEFAULTS.allowedHosts;
  const origin =
    config.checkOrigin ??
    sameHostOrigin(
      config.allowedOriginHosts ?? MCP_ENDPOINT_DEFAULTS.allowedOriginHosts,
    );
  if (!allowedHosts.length) return [origin];
  return [hostAllowlist(allowedHosts), origin];
}

/**
 * An MCP Streamable HTTP endpoint on the SDK's `createMcpHandler`: each
 * request is authenticated first, then served by a server holding only the
 * tools `tools(principal)` returns. Tool errors reach the caller only as an
 * `AppError` below 500; anything else is logged and answered `INTERNAL`.
 */
export function createMcpEndpoint<Principal>(
  config: McpEndpointConfig<Principal>,
): McpEndpoint {
  const { logger } = config;
  const maxResultBytes = checkedMaxResultBytes(
    config.maxResultBytes ?? MCP_ENDPOINT_DEFAULTS.maxResultBytes,
    "maxResultBytes",
  );
  const checks = requestChecks(config);
  // The SDK hands the factory the same AuthInfo object the request was
  // served with, on both protocol eras; it is the only per-request value
  // both reach, so it carries the principal.
  const principals = new WeakMap<AuthInfo, Authenticated<Principal>>();

  function tooLarge(details: TooLargeDetails): CallToolResult {
    if (config.tooLarge === undefined) return defaultTooLarge(details);
    try {
      return config.tooLarge(details);
    } catch (error) {
      logger.error({ err: error, tool: details.tool }, "mcp tooLarge failed");
      return defaultTooLarge(details);
    }
  }

  function capResult(guarded: GuardedCall, details: TooLargeDetails): Sized {
    if (details.bytes <= details.maxBytes) return guarded;
    return {
      result: tooLarge(details),
      outcome: MCP_CALL_OUTCOME.too_large,
      code: RESULT_TOO_LARGE_CODE,
    };
  }

  async function report(call: McpToolCall<Principal>): Promise<void> {
    if (config.onCall === undefined) return;
    try {
      await config.onCall(call);
    } catch (error) {
      logger.error({ err: error, tool: call.tool }, "mcp onCall failed");
    }
  }

  async function invoke(
    principal: Principal,
    invocation: ToolInvocation,
  ): Promise<CallToolResult> {
    const started = performance.now();
    const guarded = await guardedCall(
      invocation.authorize,
      invocation.produce,
      logger.child({ tool: invocation.tool }),
      invocation.present,
    );
    const sized = capResult(guarded, {
      tool: invocation.tool,
      bytes: resultBytes(guarded.result),
      maxBytes: invocation.maxResultBytes ?? maxResultBytes,
    });
    await report({
      principal,
      tool: invocation.tool,
      outcome: sized.outcome,
      code: sized.code,
      durationMs: performance.now() - started,
    });
    return sized.result;
  }

  async function buildServer(context: McpRequestContext) {
    const authenticated = context.authInfo && principals.get(context.authInfo);
    if (!authenticated) {
      throw new Error("MCP request reached the server unauthenticated.");
    }
    const { principal } = authenticated;
    const server = createMcpServer(config.info);
    const serving: ToolServing<Principal> = {
      principal,
      invoke: (invocation) => invoke(principal, invocation),
    };
    for (const tool of await config.tools(principal)) {
      tool.register(server, serving);
    }
    return server;
  }

  const handler = createMcpHandler(buildServer, {
    legacy: HTTP_LEGACY[config.legacy ?? MCP_ENDPOINT_DEFAULTS.legacy],
    responseMode: config.responseMode,
    maxRequestBodySize: config.maxRequestBodySize,
    keepAliveMs: config.keepAliveMs,
    onerror:
      config.onTransportError ??
      ((error) => logger.warn({ err: error }, "mcp transport")),
  });

  async function refusedBeforeAuth(
    request: Request,
  ): Promise<Response | undefined> {
    for (const check of checks) {
      const refused = await check(request);
      if (refused !== undefined) return refused;
    }
    return undefined;
  }

  async function authenticate(
    request: Request,
  ): Promise<Principal | Response | null | undefined> {
    try {
      return await config.authenticate(request);
    } catch (error) {
      if (config.authenticateFailed === undefined) {
        return authenticateFailedResponse(error, logger);
      }
      return config.authenticateFailed(error, request);
    }
  }

  async function serve(request: Request): Promise<Response> {
    const refused = await refusedBeforeAuth(request);
    if (refused !== undefined) return refused;
    const principal = await authenticate(request);
    if (principal instanceof Response) return principal;
    // Undefined as well as null: an inferred authenticate that falls off its
    // end returns undefined, and TypeScript accepts it as a principal.
    if (principal === null || principal === undefined) {
      return (config.unauthenticated ?? unauthenticatedResponse)(request);
    }
    const authInfo: AuthInfo = { token: "", clientId: "", scopes: [] };
    principals.set(authInfo, { principal });
    return handler.fetch(request, { authInfo });
  }

  return { fetch: serve, notify: handler.notify, close: handler.close };
}
