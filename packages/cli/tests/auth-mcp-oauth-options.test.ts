import { describe, expect, test } from "bun:test";
import { grant, json, nextAddress, redeem, register } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime } from "./auth-mcp-harness";

const METADATA_PATH = "/.well-known/oauth-authorization-server/auth";

async function withRuntime(
  answers: Parameters<typeof createMcpRuntime>[0],
  run: (runtime: McpRuntime) => Promise<void>,
): Promise<void> {
  const runtime = await createMcpRuntime(answers);
  try {
    await run(runtime);
  } finally {
    runtime.cleanup();
  }
}

async function tokens(runtime: McpRuntime, email: string) {
  const issued = await grant(runtime, email);
  const response = await redeem(runtime, {
    grant_type: "authorization_code",
    code: issued.code,
    code_verifier: issued.verifier,
    client_id: issued.clientId,
  });
  return { clientId: issued.clientId, body: await json(response) };
}

describe("refresh tokens", () => {
  test("with mcpRefreshReuseSeconds=0 a refresh token is spent on first use", async () => {
    await withRuntime({ mcpRefreshReuseSeconds: 0 }, async (runtime) => {
      const { clientId, body } = await tokens(runtime, "refresh@example.com");
      const fields = {
        grant_type: "refresh_token",
        refresh_token: String(body.refresh_token),
        client_id: clientId,
      };
      const first = await redeem(runtime, fields);
      expect(first.status).toBe(200);
      const again = await redeem(runtime, fields);
      expect({
        status: again.status,
        error: (await json(again)).error,
      }).toEqual({
        status: 400,
        error: "invalid_grant",
      });
    });
  });

  test("with mcpRefreshTokens=false no refresh token is issued or advertised", async () => {
    await withRuntime({ mcpRefreshTokens: false }, async (runtime) => {
      const metadata = await json(await runtime.web(METADATA_PATH));
      expect({
        grants: metadata.grant_types_supported,
        scopes: metadata.scopes_supported,
      }).toEqual({ grants: ["authorization_code"], scopes: ["read", "write"] });
    });
  });
});

describe("client registration", () => {
  test("registrations past mcpRegistrationMax in the window are refused", async () => {
    await withRuntime({ mcpRegistrationMax: 2 }, async (runtime) => {
      const address = nextAddress();
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        statuses.push((await register(runtime, undefined, address)).status);
      }
      expect(statuses.map((status) => status < 300)).toEqual([
        true,
        true,
        false,
      ]);
      expect(statuses[2]).toBe(429);
    });
  });

  test("mcpRedirectOrigins limits where a client may be sent back to", async () => {
    await withRuntime(
      { mcpRedirectOrigins: "https://claude.ai,http://localhost" },
      async (runtime) => {
        const outside = await register(
          runtime,
          "https://evil.example/callback",
        );
        const body = await json(outside);
        expect({
          status: outside.status,
          error: body.error,
          description: body.error_description,
        }).toEqual({
          status: 400,
          error: "invalid_redirect_uri",
          description:
            "A redirect URI uses an origin this server does not accept.",
        });
        const loopback = await register(
          runtime,
          "http://localhost:53682/callback",
        );
        expect(loopback.status).toBeLessThan(300);
        const unlisted = await register(
          runtime,
          "http://127.0.0.1:53682/callback",
        );
        expect(unlisted.status).toBe(400);
        const listed = await register(runtime);
        expect(listed.status).toBeLessThan(300);
      },
    );
  });

  test("with mcpClientRegistration=none nothing registers and none is advertised", async () => {
    await withRuntime({ mcpClientRegistration: "none" }, async (runtime) => {
      const metadata = await json(await runtime.web(METADATA_PATH));
      expect(metadata.registration_endpoint).toBeUndefined();
      expect((await register(runtime)).status).toBe(404);
    });
  });
});
