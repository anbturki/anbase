import { sharedConfigSpecifier } from "../paths";
import { AUTH_CONFIG_FILE, AUTH_ROUTE_FILE } from "./files";
import { AUTH_MOUNT } from "./sent-links";

/**
 * @elysiajs/cors is not used here: it answers preflights from an onRequest
 * hook, which Elysia runs for every route of the app, even when the plugin
 * is mounted inside a group, so every other route's OPTIONS got the auth
 * policy. The auth handler answers CORS for its own mount only.
 */
export function authRoutesSource(scope: string): string {
  return `import { config } from "${sharedConfigSpecifier(scope)}";
import { Elysia } from "elysia";
import { ${AUTH_CONFIG_FILE.exported} } from "../lib/${AUTH_CONFIG_FILE.file}";

// Sessions are cookie-based, so the browser only sends them cross-origin
// when the response allows credentials - and a credentialed response cannot
// carry a wildcard origin. An unset TRUSTED_ORIGINS allows only loopback
// origins (local dev on any port), whatever NODE_ENV says: a deployed
// backend missing both would otherwise let any site read its sessions.
const trustedOrigins: readonly string[] = config.cors.origins;
const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];
const LOOPBACK_PROTOCOLS: readonly string[] = ["http:", "https:"];

function isLoopback(origin: string): boolean {
  if (!URL.canParse(origin)) return false;
  const { protocol, hostname } = new URL(origin);
  return LOOPBACK_PROTOCOLS.includes(protocol) && LOOPBACK_HOSTS.includes(hostname);
}

// How long a browser may reuse a preflight answer.
const PREFLIGHT_MAX_AGE_SECONDS = 5;

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (origin === null) return null;
  if (trustedOrigins.includes(origin)) return origin;
  if (!trustedOrigins.length && isLoopback(origin)) return origin;
  return null;
}

function addCors(headers: Headers, origin: string | null): Headers {
  headers.append("vary", "Origin");
  if (origin === null) return headers;
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-credentials", "true");
  return headers;
}

// The answer depends on what the preflight asked for, so caches key on it.
const PREFLIGHT_VARY = "Access-Control-Request-Method, Access-Control-Request-Headers";

function preflight(request: Request, origin: string | null): Response {
  const headers = addCors(new Headers(), origin);
  headers.append("vary", PREFLIGHT_VARY);
  const method = request.headers.get("access-control-request-method");
  const requested = request.headers.get("access-control-request-headers");
  if (origin !== null && method !== null) {
    headers.set("access-control-allow-methods", method);
  }
  if (origin !== null && requested !== null) {
    headers.set("access-control-allow-headers", requested);
  }
  headers.set("access-control-max-age", String(PREFLIGHT_MAX_AGE_SECONDS));
  return new Response(null, { status: 204, headers });
}

function withCors(response: Response, origin: string | null): Response {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: addCors(new Headers(response.headers), origin),
  });
}

// .all, not .get + .post: plugin flows use DELETE/PATCH/PUT and browsers
// preflight with OPTIONS. CORS is answered here, for this mount only, so
// other routes keep their own.
export const ${AUTH_ROUTE_FILE.exported} = new Elysia().all(
  "${AUTH_MOUNT}/*",
  async ({ request }) => {
    const origin = allowedOrigin(request);
    if (request.method === "OPTIONS") return preflight(request, origin);
    return withCors(await ${AUTH_CONFIG_FILE.exported}.handler(request), origin);
  },
);
`;
}
