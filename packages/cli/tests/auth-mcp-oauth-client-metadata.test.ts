import { describe, expect, test } from "bun:test";
import { CALLBACK, json, nextAddress, signUp } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime, WEB } from "./auth-mcp-harness";

const EVIL = "https://evil.example/callback";
const ALLOWLIST = { mcpRedirectOrigins: "https://claude.ai" } as const;
const OWNER = { ...ALLOWLIST, mcpClientManagement: "owner" } as const;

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

function send(
  runtime: McpRuntime,
  path: string,
  body: object,
  cookie = "",
): Promise<Response> {
  return runtime.api(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: WEB,
      "x-forwarded-for": nextAddress(),
      cookie,
    },
    body: JSON.stringify(body),
  });
}

async function refusal(response: Response) {
  return { status: response.status, error: (await json(response)).error };
}

async function clientUris(runtime: McpRuntime, cookie: string, id: string) {
  const response = await runtime.api(`/oauth2/get-client?client_id=${id}`, {
    headers: { cookie, origin: WEB },
  });
  return (await json(response)).redirect_uris;
}

describe("client metadata on every write", () => {
  test("an update-client decoy at the top level cannot carry an unlisted redirect", async () => {
    await withRuntime(OWNER, async (runtime) => {
      const { cookie } = await signUp(runtime, "decoy@example.com");
      const created = await send(
        runtime,
        "/oauth2/create-client",
        { redirect_uris: [CALLBACK] },
        cookie,
      );
      const id = String((await json(created)).client_id);
      const decoy = await send(
        runtime,
        "/oauth2/update-client",
        {
          client_id: id,
          redirect_uris: [CALLBACK],
          update: { redirect_uris: [EVIL] },
        },
        cookie,
      );
      expect(await refusal(decoy)).toEqual({
        status: 400,
        error: "invalid_redirect_uri",
      });
      expect(await clientUris(runtime, cookie, id)).toEqual([CALLBACK]);
    });
  });

  test("back-channel logout is refused on register and create", async () => {
    await withRuntime({ mcpClientManagement: "owner" }, async (runtime) => {
      const { cookie } = await signUp(runtime, "logout@example.com");
      const metadata = {
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
        backchannel_logout_uri: "https://internal.example/logout",
      };
      const expected = { status: 400, error: "invalid_client_metadata" };
      expect(
        await refusal(await send(runtime, "/oauth2/register", metadata)),
      ).toEqual(expected);
      const created = await send(
        runtime,
        "/oauth2/create-client",
        metadata,
        cookie,
      );
      expect(await refusal(created)).toEqual(expected);
      const sessionOnly = {
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
        backchannel_logout_session_required: true,
      };
      expect(
        await refusal(await send(runtime, "/oauth2/register", sessionOnly)),
      ).toEqual(expected);
    });
  });

  test("post-logout redirect URIs keep to the allowlist too", async () => {
    await withRuntime(ALLOWLIST, async (runtime) => {
      const response = await send(runtime, "/oauth2/register", {
        redirect_uris: [CALLBACK],
        post_logout_redirect_uris: [EVIL],
        token_endpoint_auth_method: "none",
      });
      expect(await refusal(response)).toEqual({
        status: 400,
        error: "invalid_redirect_uri",
      });
    });
  });

  test("with management off, a registration carrying a session is refused (401)", async () => {
    await withRuntime({}, async (runtime) => {
      const { cookie } = await signUp(runtime, "session@example.com");
      const response = await send(
        runtime,
        "/oauth2/register",
        { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" },
        cookie,
      );
      expect({
        status: response.status,
        id: (await json(response)).client_id,
      }).toEqual({
        status: 401,
        id: undefined,
      });
    });
  });
});
