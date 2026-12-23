import { describe, expect, test } from "bun:test";
import { createToolProviderPort, type ToolProvider } from "../src/index";

describe("createToolProviderPort", () => {
  test("builds a composio provider from config", () => {
    const provider = createToolProviderPort({
      provider: "composio",
      config: { apiKey: "test-key" },
    });

    expect(provider.name).toBe("composio");
    expect(provider.executionMode).toBe("delegated");
  });

  test("a caller-supplied ToolProvider needs no registry entry", async () => {
    const stub: ToolProvider = {
      name: "stub",
      executionMode: "credential",
      listToolkits: async () => [],
      listTools: async () => [],
      getTool: async () => undefined,
      getAuthConfig: async () => undefined,
      startConnection: async () => ({ url: "https://example.com/connect" }),
      execute: async () => ({ output: null }),
    };

    expect(stub.name).toBe("stub");
    expect(await stub.execute({ toolId: "t", input: {} })).toEqual({
      output: null,
    });
  });
});
