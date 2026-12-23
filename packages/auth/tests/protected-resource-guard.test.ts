import { describe, expect, test } from "bun:test";
import {
  ACCESS_TOKEN_REFUSAL,
  type AccessTokenClaims,
  type AccessTokenVerifierPort,
  createProtectedResourceGuard,
  type ProtectedResourceGuardConfig,
} from "../src/index";

const RESOURCE = "https://api.example.com/mcp";
const ISSUER = "https://app.example.com/auth";
const METADATA =
  "https://api.example.com/.well-known/oauth-protected-resource/mcp";
const NOW = new Date("2026-09-30T12:00:00Z");
const NOW_S = NOW.getTime() / 1000;
const TOKEN = "good.token.value";

const VALID: AccessTokenClaims = {
  iss: ISSUER,
  aud: RESOURCE,
  sub: "user-1",
  client_id: "client-1",
  scope: "read write",
  exp: NOW_S + 3600,
  iat: NOW_S,
};

function verifierFor(
  claims: AccessTokenClaims | null,
): AccessTokenVerifierPort {
  return {
    verify: async (token) => (token === TOKEN ? claims : null),
  };
}

function guardFor(
  claims: AccessTokenClaims | null,
  config: Partial<ProtectedResourceGuardConfig> = {},
) {
  return createProtectedResourceGuard({
    resource: RESOURCE,
    authorizationServers: [ISSUER],
    verifier: verifierFor(claims),
    requiredScopes: ["read"],
    now: () => NOW,
    ...config,
  });
}

function request(token?: string): Request {
  const headers = new Headers();
  if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
  return new Request(RESOURCE, { method: "POST", headers });
}

async function refusalOf(claims: AccessTokenClaims | null, token = TOKEN) {
  const result = await guardFor(claims).authenticate(request(token));
  if (result.ok) throw new Error("expected a refusal");
  return { refusal: result.refusal, status: result.status };
}

describe("createProtectedResourceGuard", () => {
  test("accepts a valid token and names who it acts for", async () => {
    const result = await guardFor(VALID).authenticate(request(TOKEN));
    expect(result).toEqual({
      ok: true,
      principal: {
        subject: "user-1",
        clientId: "client-1",
        scopes: ["read", "write"],
        expiresAt: new Date((NOW_S + 3600) * 1000),
        claims: VALID,
      },
    });
  });

  test("no token: 401 pointing at the metadata, with the scopes to ask for", async () => {
    const result = await guardFor(VALID).authenticate(request());
    expect(result).toEqual({
      ok: false,
      refusal: ACCESS_TOKEN_REFUSAL.missing,
      status: 401,
      wwwAuthenticate: `Bearer scope="read", resource_metadata="${METADATA}"`,
    });
  });

  test("a token the verifier does not accept is 401 invalid_token", async () => {
    const result = await guardFor(VALID).authenticate(request("forged"));
    expect(result).toEqual({
      ok: false,
      refusal: ACCESS_TOKEN_REFUSAL.invalid,
      status: 401,
      wwwAuthenticate: `Bearer error="invalid_token", resource_metadata="${METADATA}", error_description="The access token is not valid."`,
    });
  });

  test("a token for another resource is refused", async () => {
    expect(
      await refusalOf({ ...VALID, aud: "https://api.example.com/other" }),
    ).toEqual({ refusal: ACCESS_TOKEN_REFUSAL.wrong_audience, status: 401 });
    expect(await refusalOf({ ...VALID, aud: undefined })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.wrong_audience,
      status: 401,
    });
  });

  test("an audience list naming this resource, in any case of host, is accepted", async () => {
    const aud = ["https://other.example", "HTTPS://API.EXAMPLE.COM/mcp"];
    const result = await guardFor({ ...VALID, aud }).authenticate(
      request(TOKEN),
    );
    expect(result.ok).toBe(true);
  });

  test("a token from another issuer, or with none, is refused", async () => {
    expect(await refusalOf({ ...VALID, iss: "https://evil.example" })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.wrong_issuer,
      status: 401,
    });
    expect(await refusalOf({ ...VALID, iss: undefined })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.wrong_issuer,
      status: 401,
    });
  });

  test("an expired token, one not valid yet, and one that never expires are refused", async () => {
    expect(await refusalOf({ ...VALID, exp: NOW_S })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.expired,
      status: 401,
    });
    expect(await refusalOf({ ...VALID, nbf: NOW_S + 60 })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.not_yet_valid,
      status: 401,
    });
    expect(await refusalOf({ ...VALID, exp: undefined })).toEqual({
      refusal: ACCESS_TOKEN_REFUSAL.invalid,
      status: 401,
    });
  });

  test("a sender-constrained (DPoP-bound) token is refused as a bearer token", async () => {
    const result = await guardFor({
      ...VALID,
      cnf: { jkt: "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I" },
    }).authenticate(request(TOKEN));
    expect(result).toEqual({
      ok: false,
      refusal: ACCESS_TOKEN_REFUSAL.sender_constrained,
      status: 401,
      wwwAuthenticate: `Bearer error="invalid_token", resource_metadata="${METADATA}", error_description="The access token is bound to a key and cannot be used as a bearer token."`,
    });
  });

  test("clock tolerance lets a just-expired token through", async () => {
    const guard = guardFor(
      { ...VALID, exp: NOW_S - 5 },
      { clockToleranceSeconds: 10 },
    );
    expect((await guard.authenticate(request(TOKEN))).ok).toBe(true);
  });

  test("a missing scope is 403 insufficient_scope naming every scope the request needs", async () => {
    const guard = guardFor({ ...VALID, scope: "read" });
    const result = await guard.authenticate(request(TOKEN), {
      scopes: ["write", "admin"],
    });
    expect(result).toEqual({
      ok: false,
      refusal: ACCESS_TOKEN_REFUSAL.insufficient_scope,
      status: 403,
      wwwAuthenticate: `Bearer error="insufficient_scope", scope="read write admin", resource_metadata="${METADATA}", error_description="The access token lacks a scope this request needs."`,
    });
  });

  test("a scope matcher can let a broader scope cover a narrower one", async () => {
    const guard = guardFor(
      { ...VALID, scope: "files" },
      {
        requiredScopes: ["files:read"],
        isScopeSatisfied: (required, granted) =>
          granted.has(required) || granted.has(required.split(":")[0] ?? ""),
      },
    );
    expect((await guard.authenticate(request(TOKEN))).ok).toBe(true);
  });

  test("descriptions can be replaced, but not with one that breaks the header", () => {
    expect(() =>
      guardFor(VALID, { descriptions: { expired: 'bad "quote"' } }),
    ).toThrow("description must be printable ASCII");
  });

  test("serves its metadata and where to find it", () => {
    const guard = guardFor(VALID, { scopesSupported: ["read", "write"] });
    expect({
      path: guard.metadataPath,
      url: guard.metadataUrl,
      resource: guard.metadata.resource,
      servers: guard.metadata.authorization_servers,
    }).toEqual({
      path: "/.well-known/oauth-protected-resource/mcp",
      url: METADATA,
      resource: RESOURCE,
      servers: [ISSUER],
    });
  });

  test("a verifier that cannot run fails the request instead of refusing the token", async () => {
    const guard = createProtectedResourceGuard({
      resource: RESOURCE,
      authorizationServers: [ISSUER],
      verifier: {
        verify: async () => {
          throw new Error("key set unreachable");
        },
      },
    });
    await expect(guard.authenticate(request(TOKEN))).rejects.toThrow(
      "key set unreachable",
    );
  });
});
