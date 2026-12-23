import { describe, expect, test } from "bun:test";
import {
  ComposioAuthConfigNotFoundError,
  ComposioToolNotFoundError,
} from "@composio/core";
import {
  type ComposioClientPort,
  ComposioConnectionLinkError,
  ComposioListFilterRequiredError,
  ComposioToolRunFailedError,
  composioToolProviderFromClient,
  type RawComposioTool,
  type RawComposioToolkit,
} from "../src/adapters/composio";

const TOOL: RawComposioTool = {
  slug: "GITHUB_CREATE_ISSUE",
  name: "Create Issue",
  description: "Create a GitHub issue",
  toolkit: { slug: "github" },
  inputParameters: { type: "object" },
  outputParameters: { type: "object" },
};

const TOOLKIT: RawComposioToolkit = { slug: "github", name: "GitHub" };

function fakeClient(
  overrides: Partial<ComposioClientPort> = {},
): ComposioClientPort {
  return {
    tools: {
      getRawComposioTools: async () => [TOOL],
      getRawComposioToolBySlug: async () => TOOL,
      execute: async () => ({
        data: { ok: true },
        error: null,
        successful: true,
      }),
    },
    toolkits: {
      get: async () => [TOOLKIT],
    },
    authConfigs: {
      get: async (id) => ({ id, toolkit: { slug: "github" } }),
    },
    connectedAccounts: {
      link: async () => ({
        id: "conn_1",
        redirectUrl: "https://composio.dev/connect",
      }),
    },
    ...overrides,
  };
}

describe("composioToolProviderFromClient", () => {
  test("is delegated execution mode", () => {
    const provider = composioToolProviderFromClient(fakeClient());
    expect(provider.executionMode).toBe("delegated");
    expect(provider.name).toBe("composio");
  });

  test("listToolkits maps slug/name", async () => {
    const provider = composioToolProviderFromClient(fakeClient());
    expect(await provider.listToolkits()).toEqual([
      { key: "github", displayName: "GitHub" },
    ]);
  });

  test("listTools passes an explicit toolkits filter and maps the raw tool", async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      tools: {
        getRawComposioTools: async (query) => {
          calls.push(query);
          return [TOOL];
        },
        getRawComposioToolBySlug: async () => TOOL,
        execute: async () => ({ data: {}, error: null, successful: true }),
      },
    });

    const tools =
      await composioToolProviderFromClient(client).listTools("github");

    expect(calls).toEqual([{ toolkits: ["github"] }]);
    expect(tools).toEqual([
      {
        id: "GITHUB_CREATE_ISSUE",
        toolkit: "github",
        name: "Create Issue",
        description: "Create a GitHub issue",
        inputSchema: { type: "object" },
        outputSchema: { type: "object" },
      },
    ]);
  });

  test("listTools refuses an unfiltered call, since Composio has no unfiltered listing mode", async () => {
    const provider = composioToolProviderFromClient(fakeClient());
    await expect(provider.listTools()).rejects.toBeInstanceOf(
      ComposioListFilterRequiredError,
    );
  });

  test("getTool returns undefined for a not-found tool instead of throwing", async () => {
    const client = fakeClient({
      tools: {
        getRawComposioTools: async () => [],
        getRawComposioToolBySlug: async () => {
          throw new ComposioToolNotFoundError("not found");
        },
        execute: async () => ({ data: {}, error: null, successful: true }),
      },
    });

    expect(
      await composioToolProviderFromClient(client).getTool("nope"),
    ).toBeUndefined();
  });

  test("getAuthConfig returns undefined for a not-found auth config instead of throwing", async () => {
    const client = fakeClient({
      authConfigs: {
        get: async () => {
          throw new ComposioAuthConfigNotFoundError("not found");
        },
      },
    });

    expect(
      await composioToolProviderFromClient(client).getAuthConfig("nope"),
    ).toBeUndefined();
  });

  test("startConnection maps redirectUrl to url and id to connectionHandle", async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      connectedAccounts: {
        link: async (userId, authConfigId, options) => {
          calls.push({ userId, authConfigId, options });
          return { id: "conn_1", redirectUrl: "https://composio.dev/connect" };
        },
      },
    });

    const result = await composioToolProviderFromClient(client).startConnection(
      {
        authConfigId: "auth_1",
        redirectUrl: "https://caller.example/callback",
      },
    );

    expect(result).toEqual({
      url: "https://composio.dev/connect",
      connectionHandle: "conn_1",
    });
    expect(calls).toEqual([
      {
        userId: "default",
        authConfigId: "auth_1",
        options: { callbackUrl: "https://caller.example/callback" },
      },
    ]);
  });

  test("startConnection throws ComposioConnectionLinkError when Composio returns no redirectUrl", async () => {
    const client = fakeClient({
      connectedAccounts: {
        link: async () => ({ id: "conn_1", redirectUrl: null }),
      },
    });

    const error = await composioToolProviderFromClient(client)
      .startConnection({ authConfigId: "auth_1" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ComposioConnectionLinkError);
    expect((error as ComposioConnectionLinkError).connectionId).toBe("conn_1");
  });

  test("execute maps toolId/connectionHandle/input and always skips version check", async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      tools: {
        getRawComposioTools: async () => [],
        getRawComposioToolBySlug: async () => TOOL,
        execute: async (slug, body) => {
          calls.push({ slug, body });
          return { data: { issueId: 1 }, error: null, successful: true };
        },
      },
    });

    const result = await composioToolProviderFromClient(client).execute({
      toolId: "GITHUB_CREATE_ISSUE",
      connectionHandle: "conn_1",
      input: { title: "Bug" },
    });

    expect(result).toEqual({ output: { issueId: 1 } });
    expect(calls).toEqual([
      {
        slug: "GITHUB_CREATE_ISSUE",
        body: {
          userId: "default",
          connectedAccountId: "conn_1",
          arguments: { title: "Bug" },
          dangerouslySkipVersionCheck: true,
        },
      },
    ]);
  });

  test("execute throws ComposioToolRunFailedError when Composio reports the run as unsuccessful", async () => {
    const client = fakeClient({
      tools: {
        getRawComposioTools: async () => [],
        getRawComposioToolBySlug: async () => TOOL,
        execute: async () => ({
          data: {},
          error: "rate limited",
          successful: false,
        }),
      },
    });

    const error = await composioToolProviderFromClient(client)
      .execute({ toolId: "GITHUB_CREATE_ISSUE", input: {} })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ComposioToolRunFailedError);
    expect((error as ComposioToolRunFailedError).toolId).toBe(
      "GITHUB_CREATE_ISSUE",
    );
    expect((error as ComposioToolRunFailedError).composioError).toBe(
      "rate limited",
    );
  });
});
