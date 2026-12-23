import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import { grant, json, redeem } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime } from "./auth-mcp-harness";

// Every MCP OAuth model renamed, plus a field of several, on a real
// better-auth: the provider and the jwt plugin must read and write them
// under the configured names. Its own file: the jwt plugin merges its schema
// option into a module-level object, so a rename outlives one instance.
const RENAMED: AuthAnswers = {
  modelNames:
    "oauthClient=mcpClient,oauthResource=mcpResource,oauthClientResource=mcpClientResource,oauthRefreshToken=mcpRefreshToken,oauthAccessToken=mcpAccessToken,oauthConsent=mcpConsent,oauthClientAssertion=mcpClientAssertion,jwks=signingKey",
  fieldNames:
    "oauthAccessToken.userId=ownerId,oauthConsent.scopes=grantedScopes,oauthRefreshToken.token=tokenHash,jwks.privateKey=secretKey",
};

const RENAMED_TABLES = [
  "mcpAccessToken",
  "mcpClient",
  "mcpClientAssertion",
  "mcpClientResource",
  "mcpConsent",
  "mcpRefreshToken",
  "mcpResource",
  "signingKey",
];

let runtime: McpRuntime;

beforeAll(async () => {
  runtime = await createMcpRuntime(RENAMED);
});

afterAll(() => runtime.cleanup());

function rows(table: string): Record<string, unknown>[] {
  return runtime.tables[table] ?? [];
}

describe("renamed MCP OAuth models on a real better-auth", () => {
  test("auth-mcp.ts passes the names to the provider and the jwt plugin", () => {
    const source = runtime.readRendered("apps/backend/src/lib/auth-mcp.ts");
    expect(source).toContain(`  schema: {
    oauthClient: {
      modelName: "mcpClient",
    },`);
    expect(source).toContain(`    oauthAccessToken: {
      modelName: "mcpAccessToken",
      fields: {
        userId: "ownerId",
      },
    },`);
    expect(source).toContain(`  jwt({
    jwt: { issuer: MCP_ISSUER },
    schema: {
      jwks: {
        modelName: "signingKey",
        fields: {
          privateKey: "secretKey",
        },
      },
    },
  }),`);
  });

  test("the tables are only the renamed ones, and the protected resource lands in its own", () => {
    const named = Object.keys(runtime.tables).filter(
      (name) => name.startsWith("oauth") || name === "jwks",
    );
    const missing = RENAMED_TABLES.filter((name) => !(name in runtime.tables));
    expect({ named, missing }).toEqual({ named: [], missing: [] });
    expect(rows("mcpResource").map((row) => row.identifier)).toEqual([
      "http://localhost:8080/mcp",
    ]);
  });

  test("the whole flow writes the renamed tables and columns, and the token verifies", async () => {
    const issued = await grant(runtime, "renamed@example.com");
    const response = await redeem(runtime, {
      grant_type: "authorization_code",
      code: issued.code,
      code_verifier: issued.verifier,
      client_id: issued.clientId,
    });
    const tokens = await json(response);
    expect(response.status).toBe(200);
    const result = await runtime.guard.authenticate(
      new Headers({ authorization: `Bearer ${String(tokens.access_token)}` }),
      { scopes: ["read"] },
    );
    expect(result.ok && result.principal.subject).toBe(issued.userId);
    const consent = rows("mcpConsent")[0];
    const refresh = rows("mcpRefreshToken")[0];
    const key = rows("signingKey")[0];
    expect({
      clients: rows("mcpClient").map((row) => row.clientId),
      consentScopes: consent?.grantedScopes,
      refreshHashed: typeof refresh?.tokenHash,
      keyStored: typeof key?.secretKey,
    }).toEqual({
      clients: [issued.clientId],
      consentScopes: ["read", "offline_access"],
      refreshHashed: "string",
      keyStored: "string",
    });
  });

  test("a refresh rotates through the renamed refresh-token table", async () => {
    const issued = await grant(runtime, "rotate@example.com");
    const first = await json(
      await redeem(runtime, {
        grant_type: "authorization_code",
        code: issued.code,
        code_verifier: issued.verifier,
        client_id: issued.clientId,
      }),
    );
    const refreshed = await redeem(runtime, {
      grant_type: "refresh_token",
      refresh_token: String(first.refresh_token),
      client_id: issued.clientId,
    });
    const body = await json(refreshed);
    expect({ status: refreshed.status, type: body.token_type }).toEqual({
      status: 200,
      type: "Bearer",
    });
  });
});
