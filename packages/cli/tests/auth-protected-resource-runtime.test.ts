import { describe, expect, test } from "bun:test";
import {
  ACCESS_TOKEN_REFUSAL,
  type AccessTokenVerifierPort,
  createProtectedResourceGuard,
} from "@anbase/auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { verifyJwsAccessToken } from "better-auth/oauth2";
import { jwt } from "better-auth/plugins";

// @anbase/auth's resource guard over tokens a real better-auth signs, checked
// against the key set its own handler serves, as a consumer's MCP endpoint
// would with better-auth's verifyJwsAccessToken as the verifier adapter.
const AUTH_ORIGIN = "http://localhost:3960";
const ISSUER = `${AUTH_ORIGIN}/auth`;
const RESOURCE = "http://localhost:3961/mcp";
const METADATA =
  "http://localhost:3961/.well-known/oauth-protected-resource/mcp";
const HOUR_S = 3600;

const auth = betterAuth({
  database: memoryAdapter({
    user: [],
    session: [],
    account: [],
    verification: [],
    jwks: [],
  }),
  secret: "a-test-secret-that-is-long-enough-000",
  baseURL: AUTH_ORIGIN,
  plugins: [jwt({ jwt: { issuer: ISSUER, audience: RESOURCE } })],
});

class KeySetUnavailable extends Error {}

async function keySet() {
  const response = await auth.handler(
    new Request(`${AUTH_ORIGIN}/api/auth/jwks`),
  );
  if (!response.ok)
    throw new KeySetUnavailable(`jwks answered ${response.status}`);
  return response.json();
}

const verifier: AccessTokenVerifierPort = {
  async verify(token) {
    try {
      return await verifyJwsAccessToken(token, {
        jwksFetch: keySet,
        verifyOptions: { issuer: ISSUER, audience: RESOURCE },
      });
    } catch (error) {
      if (error instanceof KeySetUnavailable) throw error;
      return null;
    }
  },
};

const guard = createProtectedResourceGuard({
  resource: RESOURCE,
  authorizationServers: [ISSUER],
  verifier,
  requiredScopes: ["read"],
});

async function sign(payload: Record<string, unknown>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const { token } = await auth.api.signJWT({
    body: {
      payload: {
        sub: "user-1",
        scope: "read",
        iat: now,
        exp: now + HOUR_S,
        ...payload,
      },
    },
  });
  return token;
}

function withToken(token: string): Request {
  return new Request(RESOURCE, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
}

async function refusal(token: string) {
  const result = await guard.authenticate(withToken(token));
  if (result.ok) return null;
  return {
    refusal: result.refusal,
    status: result.status,
    header: result.wwwAuthenticate,
  };
}

const INVALID = {
  refusal: ACCESS_TOKEN_REFUSAL.invalid,
  status: 401,
  header: `Bearer error="invalid_token", resource_metadata="${METADATA}", error_description="The access token is not valid."`,
};

describe("protected resource guard on better-auth tokens", () => {
  test("a token better-auth signed for this resource is accepted", async () => {
    const result = await guard.authenticate(withToken(await sign({})));
    expect(result.ok && result.principal.subject).toBe("user-1");
  });

  test("a token signed for another resource is refused", async () => {
    expect(
      await refusal(await sign({ aud: "http://localhost:3961/other" })),
    ).toEqual(INVALID);
  });

  test("an expired token is refused", async () => {
    const past = Math.floor(Date.now() / 1000) - HOUR_S;
    expect(
      await refusal(await sign({ iat: past - HOUR_S, exp: past })),
    ).toEqual(INVALID);
  });

  test("a token with a tampered payload is refused", async () => {
    const [header, , signature] = (await sign({})).split(".");
    const forged = btoa(
      JSON.stringify({ sub: "admin", aud: RESOURCE, iss: ISSUER }),
    ).replaceAll("=", "");
    expect(await refusal(`${header}.${forged}.${signature}`)).toEqual(INVALID);
  });

  test("a token without the scope the request needs is 403 naming it", async () => {
    const result = await guard.authenticate(withToken(await sign({})), {
      scopes: ["write"],
    });
    expect(
      result.ok
        ? null
        : { status: result.status, header: result.wwwAuthenticate },
    ).toEqual({
      status: 403,
      header: `Bearer error="insufficient_scope", scope="read write", resource_metadata="${METADATA}", error_description="The access token lacks a scope this request needs."`,
    });
  });

  test("no token is a 401 pointing the client at the metadata", async () => {
    const result = await guard.authenticate(
      new Request(RESOURCE, { method: "POST" }),
    );
    expect(result.ok ? null : result.wwwAuthenticate).toBe(
      `Bearer scope="read", resource_metadata="${METADATA}"`,
    );
  });
});
