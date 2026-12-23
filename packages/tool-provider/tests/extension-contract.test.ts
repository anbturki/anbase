import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { extendToolProvider } from "../src/extend-tool-provider";
import type { ToolProviderExtensions } from "../src/extension-points";
import type {
  ToolProvider,
  ToolProviderConnectRequest,
  ToolProviderConnectResult,
  ToolProviderExecuteRequest,
  ToolProviderExecuteResult,
} from "../src/tool-provider-port";

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

function fakeProvider(overrides: Partial<ToolProvider>): ToolProvider {
  return {
    name: "fake",
    executionMode: "delegated",
    listToolkits: async () => [],
    listTools: async () => [],
    getTool: async () => undefined,
    getAuthConfig: async () => undefined,
    startConnection: unused,
    execute: unused,
    ...overrides,
  };
}

function executeExtensions(
  parts: ContractParts<ToolProviderExecuteRequest, ToolProviderExecuteResult>,
): ToolProviderExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeExecute: parts.before,
      afterExecute: parts.after,
      onError: parts.onError,
    },
    overrides: { execute: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeExecute: plugin.before },
            overrides: { execute: plugin.override },
          },
        ]
      : [],
  };
}

function connectExtensions(
  parts: ContractParts<ToolProviderConnectRequest, ToolProviderConnectResult>,
): ToolProviderExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeStartConnection: parts.before,
      afterStartConnection: parts.after,
      onError: parts.onError,
    },
    overrides: { startConnection: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeStartConnection: plugin.before },
            overrides: { startConnection: plugin.override },
          },
        ]
      : [],
  };
}

const execute: ContractSubject<
  ToolProviderExecuteRequest,
  ToolProviderExecuteResult
> = {
  op: "execute",
  points: {
    before: "beforeExecute",
    after: "afterExecute",
    override: "execute",
  },
  input: { toolId: "github.list_repos", connectionHandle: "c1", input: {} },
  replacement: {
    toolId: "github.list_repos",
    connectionHandle: "c2",
    input: {},
  },
  result: { output: { repos: [] } },
  extend: (operation, parts) =>
    extendToolProvider(
      fakeProvider({ execute: operation }),
      executeExtensions(parts),
    ).execute,
};

const startConnection: ContractSubject<
  ToolProviderConnectRequest,
  ToolProviderConnectResult
> = {
  op: "startConnection",
  points: {
    before: "beforeStartConnection",
    after: "afterStartConnection",
    override: "startConnection",
  },
  input: { authConfigId: "ac_1" },
  replacement: { authConfigId: "ac_2" },
  result: { url: "https://connect.example.com/x" },
  extend: (operation, parts) =>
    extendToolProvider(
      fakeProvider({ startConnection: operation }),
      connectExtensions(parts),
    ).startConnection,
};

describe("@anbase/tool-provider extension contract: execute (beforeExecute, afterExecute, onError, execute)", () => {
  for (const contractCase of extensionContractCases(execute)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/tool-provider extension contract: startConnection (beforeStartConnection, afterStartConnection, onError, startConnection)", () => {
  for (const contractCase of extensionContractCases(startConnection)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extendToolProvider", () => {
  test("returns the provider itself when nothing is added", () => {
    const provider = fakeProvider({});
    expect(extendToolProvider(provider, {})).toBe(provider);
  });

  test("hooks see the provider name and execution mode, and catalog reads pass through", async () => {
    const seen: string[] = [];
    const provider = extendToolProvider(
      fakeProvider({
        listTools: async (toolkit) => [
          { id: `${toolkit}.a`, name: "a", inputSchema: {} },
        ],
        execute: async () => ({ output: 1 }),
      }),
      {
        hooks: {
          beforeExecute: (_request, context) => {
            seen.push(`${context.provider}:${context.executionMode}`);
          },
        },
      },
    );
    await provider.execute({ toolId: "t", input: {} });
    expect(seen).toEqual(["fake:delegated"]);
    expect(provider.name).toBe("fake");
    expect(await provider.listTools("gh")).toEqual([
      { id: "gh.a", name: "a", inputSchema: {} },
    ]);
  });
});
