import { UnauthenticatedError } from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import {
  hostHeaderValidationResponse,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { type ToolErrorInit, UNEXPECTED_FAILURE } from "../result";
import { clientSafeError } from "../run-guarded";
import type { McpRequestCheck } from "./config";

const INTERNAL_STATUS = 500;
const UNAUTHENTICATED_STATUS = 401;

// RFC 6750 section 3: a 401 for a missing token names the scheme and no error.
const BEARER_CHALLENGE = "Bearer";

export interface RefusalInit extends ToolErrorInit {
  status: number;
  /** The `WWW-Authenticate` value, for a 401 or 403 an MCP client should act on. */
  wwwAuthenticate?: string;
}

/** A coded refusal, `{ error: { code, message } }`, with its challenge header when there is one. */
export function refusalResponse(refusal: RefusalInit): Response {
  const { status, wwwAuthenticate, ...error } = refusal;
  const headers = new Headers();
  if (wwwAuthenticate !== undefined) {
    headers.set("www-authenticate", wwwAuthenticate);
  }
  return Response.json({ error }, { status, headers });
}

/** The default answer to a request `authenticate` returned null or undefined for. */
export function unauthenticatedResponse(): Response {
  const error = new UnauthenticatedError();
  return refusalResponse({
    status: UNAUTHENTICATED_STATUS,
    code: error.code,
    message: error.message,
    wwwAuthenticate: BEARER_CHALLENGE,
  });
}

/** The default answer to a thrown `authenticate`: a client-safe `AppError` keeps its status and code, anything else is masked. */
export function authenticateFailedResponse(
  error: unknown,
  logger: Logger,
): Response {
  const safe = clientSafeError(error);
  if (safe !== undefined) {
    return refusalResponse({
      status: safe.status,
      code: safe.code,
      message: safe.message,
    });
  }
  logger.error({ err: error }, "mcp authenticate failed");
  return refusalResponse({ status: INTERNAL_STATUS, ...UNEXPECTED_FAILURE });
}

/**
 * Refuses a browser request whose `Origin` names a host other than the one
 * it was sent to, so a page on another site cannot call the endpoint with
 * the visitor's cookies. Requests with no `Origin` (non-browser MCP clients)
 * pass. It does not stop DNS rebinding: there the browser sends the
 * attacker's name as both `Host` and `Origin`, so they match; `hostAllowlist`
 * is the check for that.
 */
export function sameHostOrigin(
  allowedOriginHosts: readonly string[],
): McpRequestCheck {
  return (request) => {
    const ownHost = new URL(request.url).hostname;
    return originValidationResponse(request, [ownHost, ...allowedOriginHosts]);
  };
}

/** Refuses a request whose `Host` header names none of `allowedHosts` (the SDK's DNS rebinding check). */
export function hostAllowlist(
  allowedHosts: readonly string[],
): McpRequestCheck {
  return (request) => hostHeaderValidationResponse(request, [...allowedHosts]);
}
