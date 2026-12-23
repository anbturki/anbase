import type { Manifest } from "@anbase/scaffold";
import { AnswerError, type RenderCheck } from "../../answers";
import { BACKEND_WORKERS_MODULE_ID } from "../workers/module-id";
import { usesSameOriginApiProxy } from "./client-proxy";
import { AUTH_MODULE_ID } from "./files";
import { type McpOAuthPlan, resolveMcpOAuth } from "./mcp-oauth-plan";
import { enabledMethods } from "./methods";
import { resolveSecurity } from "./security";
import { COOKIE_SAME_SITE, type CookieSameSite } from "./sets";

export interface McpOAuthSetting {
  readonly proxied: boolean;
  readonly cookieSameSite: CookieSameSite;
  /** The backend also runs as a Cloudflare Worker (backend-workers is applied). */
  readonly workers: boolean;
}

export function runsOnWorkers(manifest: Pick<Manifest, "modules">): boolean {
  return manifest.modules[BACKEND_WORKERS_MODULE_ID] !== undefined;
}

/**
 * The published endpoints need the web origin to reach the api, which only
 * the same-origin proxy gives. The consent screen must not be framed (RFC
 * 9700 section 4.16), and a Lax or Strict session cookie is what a framed,
 * cross-site page cannot send (RFC 6265bis-22 section 5.7, step 18.2.4).
 */
export function checkMcpOAuth(
  plan: McpOAuthPlan | null,
  setting: McpOAuthSetting,
): void {
  if (plan === null) return;
  if (!setting.proxied) {
    throw new Error(
      "auth: mcpOAuth publishes its sign-in, consent and token endpoints on the web origin, which needs the same-origin proxy; turn it on first: anbase add client --force --answer client.sameOriginApiProxy=true.",
    );
  }
  if (setting.cookieSameSite === COOKIE_SAME_SITE.none) {
    throw new Error(
      "auth: mcpOAuth cannot run with cookieSameSite=none: another site could frame the consent page with the session cookie attached. Use --answer auth.cookieSameSite=lax (or strict).",
    );
  }
  checkClientMetadataRuntime(plan, setting.workers);
}

/**
 * A client metadata document is fetched through a transport that pins the
 * address it checked, which workerd cannot do (its node:dns lookup throws
 * "Not implemented"; its node:https wraps fetch() and ignores `lookup`).
 */
export function checkClientMetadataRuntime(
  plan: McpOAuthPlan | null,
  workers: boolean,
): void {
  if (!plan?.clientMetadataDocuments || !workers) return;
  throw new AnswerError(
    "auth: mcpClientMetadataDocuments needs a backend that can resolve a host once and connect to the address it checked, which a Cloudflare Worker cannot do; with backend-workers applied, turn it off: --answer auth.mcpClientMetadataDocuments=false.",
  );
}

/** `anbase add` (and a change to the client module, which auth observes) runs this before any module writes. */
export function checkMcpOAuthRender({ after }: RenderCheck): void {
  const answers = after.manifest.modules[AUTH_MODULE_ID]?.answers;
  if (answers === undefined) return;
  const security = resolveSecurity(answers, enabledMethods(answers));
  checkMcpOAuth(resolveMcpOAuth(answers), {
    proxied: usesSameOriginApiProxy(after),
    cookieSameSite: security.cookieSameSite,
    workers: runsOnWorkers(after.manifest),
  });
}
