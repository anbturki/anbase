import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ISSUER, RESOURCE } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime } from "./auth-mcp-harness";

const HOUR_S = 3600;

let runtime: McpRuntime;

beforeAll(async () => {
  runtime = await createMcpRuntime({});
});

afterAll(() => runtime.cleanup());

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

describe("the MCP endpoint's guard", () => {
  test("a token signed for another resource is refused", async () => {
    const token = await runtime.signJwt({
      iss: ISSUER,
      aud: "http://localhost:8080/other",
      sub: "user-1",
      scope: "read",
      exp: nowSeconds() + HOUR_S,
    });
    const result = await runtime.guard.authenticate(
      new Headers({ authorization: `Bearer ${token}` }),
    );
    expect(result.ok ? 200 : result.status).toBe(401);
  });

  test("an expired token is refused", async () => {
    const token = await runtime.signJwt({
      iss: ISSUER,
      aud: RESOURCE,
      sub: "user-1",
      scope: "read",
      iat: nowSeconds() - 2 * HOUR_S,
      exp: nowSeconds() - HOUR_S,
    });
    const result = await runtime.guard.authenticate(
      new Headers({ authorization: `Bearer ${token}` }),
    );
    expect(result.ok ? 200 : result.status).toBe(401);
  });

  test("no token is a 401 pointing at the resource metadata", async () => {
    const result = await runtime.guard.authenticate(new Headers());
    expect(result.ok ? "" : result.wwwAuthenticate).toBe(
      'Bearer resource_metadata="http://localhost:8080/.well-known/oauth-protected-resource/mcp"',
    );
  });
});
