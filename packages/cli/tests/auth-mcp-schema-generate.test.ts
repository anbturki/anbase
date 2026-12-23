import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mcp } from "@better-auth/mcp";
import {
  type BetterAuthOptions,
  type BetterAuthPlugin,
  betterAuth,
  type DBAdapter,
} from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";
import { pgTable, text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { undeclaredModelMessage } from "../src/modules/auth/mcp-oauth-seed-source";
import { AUTH_MODEL } from "../src/modules/auth/schema-models";
import { createMcpRuntime, type McpRuntime } from "./auth-mcp-harness";
import { pluginsOf } from "./auth-mcp-values";

// `auth generate` loads auth.ts, whose betterAuth() runs every plugin's init
// against a drizzle schema that does not declare the OAuth tables yet.
// The generated guard is safe to delete once @better-auth/oauth-provider's
// seed treats this error as a missing table (better-auth/better-auth#11294):
// the first test then fails.
const UNDECLARED = undeclaredModelMessage(AUTH_MODEL.oauthResource);
const RENAMED_RESOURCE = "mcpResource";

let runtime: McpRuntime;
let plugins: BetterAuthPlugin[];
let resource: string;

beforeAll(async () => {
  runtime = await createMcpRuntime({});
  const mcpFile = await runtime.importLib("auth-mcp.ts");
  plugins = pluginsOf(mcpFile.mcpOAuthPlugins);
  resource = String(mcpFile.MCP_RESOURCE);
});

afterAll(() => runtime.cleanup());

function authOn(schema: Record<string, unknown>, list: BetterAuthPlugin[]) {
  const options: BetterAuthOptions = {
    database: drizzleAdapter(drizzle.mock({ schema }), { provider: "pg" }),
    secret: "a-test-secret-that-is-long-enough-000",
    baseURL: "http://localhost:8080",
    plugins: list,
  };
  return betterAuth(options);
}

describe("generated MCP OAuth plugins before the schema declares their tables", () => {
  test("better-auth's own mcp() still fails init on the undeclared oauthResource model", async () => {
    const raw = mcp({
      resource,
      loginPage: "/sign-in",
      consentPage: "/consent",
    });
    const auth = authOn({}, [jwt(), raw]);
    await expect(auth.$context).rejects.toThrow(UNDECLARED);
  });

  test("the generated plugins initialise, so auth generate can write the schema", async () => {
    const auth = authOn({}, plugins);
    const context = await auth.$context;
    expect(context.options.plugins?.map((plugin) => plugin.id)).toContain(
      "oauth-provider",
    );
  });

  test("any other adapter error still fails init", async () => {
    const declared = {
      oauthResource: pgTable("oauth_resource", {
        id: text("id").primaryKey(),
        identifier: text("identifier"),
      }),
    };
    const auth = authOn(declared, plugins);
    const failure = await auth.$context.then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).not.toContain(UNDECLARED);
  });
});

describe("the seed guard reads only the configured resource model's error", () => {
  test("a renamed oauthResource model still initialises", async () => {
    const renamed = await createMcpRuntime({
      modelNames: `${AUTH_MODEL.oauthResource}=${RENAMED_RESOURCE}`,
    });
    try {
      const file = await renamed.importLib("auth-mcp.ts");
      const auth = authOn({}, pluginsOf(file.mcpOAuthPlugins));
      const context = await auth.$context;
      expect(context.options.plugins?.length).toBeGreaterThan(0);
    } finally {
      renamed.cleanup();
    }
  });

  test("an undeclared-model error for another model is rethrown unchanged", async () => {
    const provider = plugins.find((plugin) => plugin.id === "oauth-provider");
    const init = provider?.init;
    if (init === undefined)
      throw new Error("the generated mcp() plugin has no init");
    const context: Parameters<typeof init>[0] = await authOn({}, [jwt()])
      .$context;
    const other = undeclaredModelMessage(AUTH_MODEL.oauthClient);
    const adapter: DBAdapter = {
      ...context.adapter,
      findOne: async () => {
        throw new Error(other);
      },
    };
    const failure = await Promise.resolve()
      .then(() => init({ ...context, adapter }))
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(other);
  });
});
