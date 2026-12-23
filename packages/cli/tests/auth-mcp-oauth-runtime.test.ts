import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  authorizePath,
  CALLBACK,
  clientId,
  grant,
  ISSUER,
  json,
  pkce,
  RESOURCE,
  redeem,
} from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime, WEB } from "./auth-mcp-harness";

const API_MOUNT = "/api/";
const METADATA_PATH = "/.well-known/oauth-authorization-server/auth";

let runtime: McpRuntime;

beforeAll(async () => {
  runtime = await createMcpRuntime({});
});

afterAll(() => runtime.cleanup());

describe("discovery", () => {
  test("the metadata sits at the issuer's RFC 8414 path and names only published endpoints", async () => {
    const response = await runtime.web(METADATA_PATH);
    const body = await json(response);
    expect({
      status: response.status,
      issuer: body.issuer,
      authorize: body.authorization_endpoint,
      token: body.token_endpoint,
      register: body.registration_endpoint,
      jwks: body.jwks_uri,
      pkce: body.code_challenge_methods_supported,
      responseTypes: body.response_types_supported,
      grants: body.grant_types_supported,
      scopes: body.scopes_supported,
    }).toEqual({
      status: 200,
      issuer: ISSUER,
      authorize: `${WEB}/auth/oauth2/authorize`,
      token: `${WEB}/auth/oauth2/token`,
      register: `${WEB}/auth/oauth2/register`,
      jwks: `${WEB}/auth/jwks`,
      pkce: ["S256"],
      responseTypes: ["code"],
      grants: ["authorization_code", "refresh_token"],
      scopes: ["read", "write", "offline_access"],
    });
    expect(JSON.stringify(body)).not.toContain(API_MOUNT);
  });

  test("the resource's own metadata points clients at that issuer", () => {
    expect({
      path: runtime.guard.metadataPath,
      resource: runtime.guard.metadata.resource,
      servers: runtime.guard.metadata.authorization_servers,
      scopes: runtime.guard.metadata.scopes_supported,
    }).toEqual({
      path: "/.well-known/oauth-protected-resource/mcp",
      resource: RESOURCE,
      servers: [ISSUER],
      scopes: ["read", "write"],
    });
  });
});

describe("dynamic client registration", () => {
  test("a public client registers and gets a client id", async () => {
    const response = await runtime.web("/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Test client",
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
      }),
    });
    const body = await json(response);
    expect({
      ok: response.status < 300,
      id: typeof body.client_id,
      secret: body.client_secret,
    }).toEqual({ ok: true, id: "string", secret: undefined });
  });
});

describe("authorization code with PKCE", () => {
  test("the whole flow stays on published paths and issues a token for the resource", async () => {
    const issued = await grant(runtime, "flow@example.com");
    for (const url of issued.visited.slice(0, 2)) {
      expect(url).not.toContain(API_MOUNT);
    }
    expect(issued.visited[0]).toStartWith(`${WEB}/auth/oauth/continue?`);
    expect(issued.visited[1]).toStartWith("/auth/oauth/consent?");
    const back = new URL(issued.visited[2] ?? "");
    expect({
      at: `${back.origin}${back.pathname}`,
      state: back.searchParams.get("state"),
      iss: back.searchParams.get("iss"),
    }).toEqual({ at: CALLBACK, state: "state-1", iss: ISSUER });

    const response = await redeem(runtime, {
      grant_type: "authorization_code",
      code: issued.code,
      code_verifier: issued.verifier,
      client_id: issued.clientId,
    });
    const tokens = await json(response);
    expect({ status: response.status, type: tokens.token_type }).toEqual({
      status: 200,
      type: "Bearer",
    });
    const result = await runtime.guard.authenticate(
      new Headers({ authorization: `Bearer ${String(tokens.access_token)}` }),
      { scopes: ["read"] },
    );
    expect(result.ok && result.principal.subject).toBe(issued.userId);
    expect(typeof tokens.refresh_token).toBe("string");
  });

  test("a code is redeemed once", async () => {
    const issued = await grant(runtime, "once@example.com");
    const fields = {
      grant_type: "authorization_code",
      code: issued.code,
      code_verifier: issued.verifier,
      client_id: issued.clientId,
    };
    expect((await redeem(runtime, fields)).status).toBe(200);
    const again = await redeem(runtime, fields);
    expect({ status: again.status, error: (await json(again)).error }).toEqual({
      status: 400,
      error: "invalid_grant",
    });
  });

  test("a wrong code verifier is refused", async () => {
    const issued = await grant(runtime, "verifier@example.com");
    const other = await pkce();
    const response = await redeem(runtime, {
      grant_type: "authorization_code",
      code: issued.code,
      code_verifier: other.verifier,
      client_id: issued.clientId,
    });
    // better-auth 1.7.6 answers 401 invalid_request here, where RFC 7636
    // section 4.6 names invalid_grant; either way no token is issued.
    const body = await json(response);
    expect({ status: response.status, token: body.access_token }).toEqual({
      status: 401,
      token: undefined,
    });
  });

  test("the plain PKCE method and a missing challenge are refused", async () => {
    const id = await clientId(runtime);
    const { challenge } = await pkce();
    for (const path of [
      authorizePath({ clientId: id, challenge, method: "plain" }),
      authorizePath({ clientId: id, challenge: "" }),
    ]) {
      const response = await runtime.web(path);
      const back = new URL(response.headers.get("location") ?? "");
      expect({
        at: `${back.origin}${back.pathname}`,
        error: back.searchParams.get("error"),
        code: back.searchParams.get("code"),
      }).toEqual({ at: CALLBACK, error: "invalid_request", code: null });
    }
  });

  test("a resource this server does not protect is refused", async () => {
    const id = await clientId(runtime);
    const { challenge } = await pkce();
    const response = await runtime.web(
      authorizePath({
        clientId: id,
        challenge,
        resource: "http://localhost:8080/other",
      }),
    );
    const location = response.headers.get("location") ?? "";
    expect(location).not.toContain("code=");
    expect(location).not.toContain("/auth/oauth/continue");
  });
});
