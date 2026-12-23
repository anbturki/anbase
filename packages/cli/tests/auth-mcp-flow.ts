import type { Json, McpRuntime } from "./auth-mcp-harness";
import { WEB } from "./auth-mcp-harness";

// What an MCP client and a person in a browser do, step by step, against
// the published paths: register, authorize with PKCE, sign in, consent,
// redeem the code.
export const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
export const RESOURCE = "http://localhost:8080/mcp";
export const ISSUER = `${WEB}/auth`;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export async function json(response: Response): Promise<Json> {
  const text = await response.text();
  if (text === "") return {};
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null) return {};
  return { ...parsed };
}

// better-auth's in-memory rate limiter is shared by every instance in the
// process and keyed by client address, so each caller gets its own address.
let lastAddress = 0;

export function nextAddress(): string {
  lastAddress += 1;
  return `198.51.100.${lastAddress}`;
}

export async function register(
  runtime: McpRuntime,
  redirectUri = CALLBACK,
  address = nextAddress(),
): Promise<Response> {
  return runtime.web("/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": address },
    body: JSON.stringify({
      client_name: "Test client",
      application_type:
        new URL(redirectUri).protocol === "http:" ? "native" : "web",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
}

export async function clientId(runtime: McpRuntime): Promise<string> {
  const body = await json(await register(runtime));
  return String(body.client_id);
}

export interface AuthorizeParams {
  readonly clientId: string;
  readonly challenge: string;
  readonly method?: string;
  readonly resource?: string;
  readonly scope?: string;
}

export function authorizePath(params: AuthorizeParams): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: CALLBACK,
    scope: params.scope ?? "read offline_access",
    state: "state-1",
    code_challenge: params.challenge,
    code_challenge_method: params.method ?? "S256",
    resource: params.resource ?? RESOURCE,
  });
  return `/auth/oauth2/authorize?${query}`;
}

export async function signUp(runtime: McpRuntime, email: string) {
  const response = await runtime.api("/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB },
    body: JSON.stringify({ email, password: "password1234", name: "Test" }),
  });
  const body = await json(response);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const user = body.user;
  const userId =
    typeof user === "object" && user !== null && "id" in user
      ? String(user.id)
      : "";
  return { cookie, userId };
}

/** A POST the web app's pages make, carrying the signed query as the auth client plugin does. */
export async function pagePost(
  runtime: McpRuntime,
  path: string,
  cookie: string,
  body: Json,
): Promise<Json> {
  const response = await runtime.api(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      origin: WEB,
      cookie,
    },
    body: JSON.stringify(body),
  });
  return json(response);
}

export function queryOf(location: string): string {
  return new URL(location, WEB).search.slice(1);
}

export async function redeem(
  runtime: McpRuntime,
  fields: Record<string, string>,
): Promise<Response> {
  return runtime.web("/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      redirect_uri: CALLBACK,
      resource: RESOURCE,
      ...fields,
    }),
  });
}

export interface Grant {
  readonly code: string;
  readonly verifier: string;
  readonly clientId: string;
  readonly userId: string;
  /** Every URL the browser was sent to on the way. */
  readonly visited: readonly string[];
}

/** Registers, authorizes, signs a new user in, consents: the code the client receives. */
export async function grant(
  runtime: McpRuntime,
  email: string,
): Promise<Grant> {
  const id = await clientId(runtime);
  const { verifier, challenge } = await pkce();
  const start = await runtime.web(authorizePath({ clientId: id, challenge }));
  const signIn = start.headers.get("location") ?? "";
  const { cookie, userId } = await signUp(runtime, email);
  const resumed = await pagePost(runtime, "/oauth2/continue", cookie, {
    postLogin: true,
    oauth_query: queryOf(signIn),
  });
  const consentUrl = String(resumed.url);
  const answered = await pagePost(runtime, "/oauth2/consent", cookie, {
    accept: true,
    oauth_query: queryOf(consentUrl),
  });
  const back = String(answered.url);
  const code = new URL(back).searchParams.get("code") ?? "";
  return {
    code,
    verifier,
    clientId: id,
    userId,
    visited: [signIn, consentUrl, back],
  };
}
