import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { grant, ISSUER, json, RESOURCE, redeem } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime, WEB } from "./auth-mcp-harness";

const METADATA_PATH = "/.well-known/oauth-authorization-server/auth";
const HOUR_S = 3600;

let runtime: McpRuntime;

beforeAll(async () => {
  runtime = await createMcpRuntime({});
});

afterAll(() => runtime.cleanup());

describe("published metadata", () => {
  test("an internal URL the table does not publish is left out, never sent", async () => {
    const { publishedMetadata } = await runtime.importLib("auth-mcp.ts");
    if (typeof publishedMetadata !== "function")
      throw new Error("not exported");
    const internal = "http://localhost:8080/api/auth";
    expect(
      publishedMetadata(
        {
          issuer: ISSUER,
          token_endpoint: `${internal}/oauth2/token`,
          userinfo_endpoint: `${internal}/oauth2/userinfo`,
          service_documentation: "https://docs.example.com",
        },
        internal,
      ),
    ).toEqual({
      issuer: ISSUER,
      token_endpoint: `${WEB}/auth/oauth2/token`,
      service_documentation: "https://docs.example.com",
    });
  });
});

describe("DPoP", () => {
  test("the published metadata does not advertise DPoP", async () => {
    const metadata = await json(await runtime.web(METADATA_PATH));
    expect(metadata.issuer).toBe(ISSUER);
    expect(Object.hasOwn(metadata, "dpop_signing_alg_values_supported")).toBe(
      false,
    );
  });

  test("the guard refuses a DPoP-bound token sent as a bearer token", async () => {
    const now = Math.floor(Date.now() / 1000);
    const bound = await runtime.signJwt({
      iss: ISSUER,
      aud: RESOURCE,
      sub: "user-1",
      scope: "read",
      exp: now + HOUR_S,
      cnf: { jkt: "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I" },
    });
    const result = await runtime.guard.authenticate(
      new Headers({ authorization: `Bearer ${bound}` }),
    );
    expect(result.ok ? null : result.refusal).toBe("sender_constrained");
  });
});

describe("framing", () => {
  test("the consent pages tell a framed load from a top-level one", async () => {
    const guard = await import(
      join(runtime.dir, "apps/client/src/lib/frame-guard.ts")
    );
    const framed = (dest: string | null) => {
      const headers = new Headers();
      if (dest !== null) headers.set("sec-fetch-dest", dest);
      return guard.isFramedRequest(headers);
    };
    expect(
      ["iframe", "frame", "embed", "object", "document", "empty", null].map(
        framed,
      ),
    ).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("refresh tokens by default", () => {
  test("a refresh token is spent on first use (mcpRefreshReuseSeconds defaults to 0)", async () => {
    const issued = await grant(runtime, "strict@example.com");
    const tokens = await json(
      await redeem(runtime, {
        grant_type: "authorization_code",
        code: issued.code,
        code_verifier: issued.verifier,
        client_id: issued.clientId,
      }),
    );
    const fields = {
      grant_type: "refresh_token",
      refresh_token: String(tokens.refresh_token),
      client_id: issued.clientId,
    };
    expect((await redeem(runtime, fields)).status).toBe(200);
    const again = await redeem(runtime, fields);
    expect({ status: again.status, error: (await json(again)).error }).toEqual({
      status: 400,
      error: "invalid_grant",
    });
  });
});
