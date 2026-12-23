import { describe, expect, test } from "bun:test";
import { CALLBACK, json, register, signUp } from "./auth-mcp-flow";
import {
  createMcpRuntime,
  type McpRuntime,
  type RuntimeOptions,
} from "./auth-mcp-harness";

const EVIL = "https://evil.example/callback";
const CLIENT_ROUTES = [
  "/oauth2/create-client",
  "/oauth2/update-client",
  "/oauth2/client/rotate-secret",
  "/oauth2/delete-client",
] as const;

async function withRuntime(
  answers: Parameters<typeof createMcpRuntime>[0],
  run: (runtime: McpRuntime) => Promise<void>,
  options: RuntimeOptions = {},
): Promise<void> {
  const runtime = await createMcpRuntime(answers, options);
  try {
    await run(runtime);
  } finally {
    runtime.cleanup();
  }
}

async function signedInPost(
  runtime: McpRuntime,
  cookie: string,
  path: string,
  body: object,
): Promise<Response> {
  return runtime.api(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      cookie,
    },
    body: JSON.stringify(body),
  });
}

describe("client management endpoints", () => {
  test("off (the default): every session-backed client route answers 404", async () => {
    await withRuntime({ mcpClientRegistration: "none" }, async (runtime) => {
      const { cookie } = await signUp(runtime, "off@example.com");
      const statuses: number[] = [];
      for (const path of CLIENT_ROUTES) {
        const response = await signedInPost(runtime, cookie, path, {
          client_id: "x",
          redirect_uris: [CALLBACK],
        });
        statuses.push(response.status);
      }
      expect(statuses).toEqual([404, 404, 404, 404]);
    });
  });

  test("off: behind disabledPaths, clientPrivileges still refuses a signed-in create", async () => {
    await withRuntime(
      { mcpClientRegistration: "none" },
      async (runtime) => {
        const { cookie } = await signUp(runtime, "privileges@example.com");
        const response = await signedInPost(
          runtime,
          cookie,
          "/oauth2/create-client",
          {
            redirect_uris: [CALLBACK],
          },
        );
        expect({
          status: response.status,
          id: (await json(response)).client_id,
        }).toEqual({
          status: 401,
          id: undefined,
        });
      },
      { withoutDisabledPaths: true },
    );
  });

  test("owner: create-client and update-client keep to mcpRedirectOrigins", async () => {
    await withRuntime(
      { mcpClientManagement: "owner", mcpRedirectOrigins: "https://claude.ai" },
      async (runtime) => {
        const { cookie } = await signUp(runtime, "owner@example.com");
        const outside = await signedInPost(
          runtime,
          cookie,
          "/oauth2/create-client",
          {
            redirect_uris: [EVIL],
          },
        );
        expect({
          status: outside.status,
          error: (await json(outside)).error,
        }).toEqual({
          status: 400,
          error: "invalid_redirect_uri",
        });
        const created = await signedInPost(
          runtime,
          cookie,
          "/oauth2/create-client",
          {
            redirect_uris: [CALLBACK],
          },
        );
        const clientId = String((await json(created)).client_id);
        expect(created.status).toBeLessThan(300);
        const moved = await signedInPost(
          runtime,
          cookie,
          "/oauth2/update-client",
          {
            client_id: clientId,
            update: { redirect_uris: [EVIL] },
          },
        );
        expect({
          status: moved.status,
          error: (await json(moved)).error,
        }).toEqual({
          status: 400,
          error: "invalid_redirect_uri",
        });
        const kept = await signedInPost(
          runtime,
          cookie,
          "/oauth2/update-client",
          {
            client_id: clientId,
            update: { redirect_uris: [CALLBACK] },
          },
        );
        expect(kept.status).toBe(200);
      },
    );
  });
});

describe("dynamic registration", () => {
  test("only public clients register: a client asking for a secret is refused", async () => {
    await withRuntime({}, async (runtime) => {
      const refused: number[] = [];
      for (const method of ["client_secret_basic", undefined]) {
        const response = await runtime.web("/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            client_name: "Confidential",
            redirect_uris: [CALLBACK],
            token_endpoint_auth_method: method,
          }),
        });
        expect((await json(response)).error).toBe("invalid_client_metadata");
        refused.push(response.status);
      }
      expect(refused).toEqual([400, 400]);
      expect((await register(runtime)).status).toBeLessThan(300);
    });
  });
});
