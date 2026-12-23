import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { Ctx } from "@anbase/scaffold";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { anbaseSpec } from "../src/versions";
import { renderAuth } from "./auth-mcp-render";

const ON = { mcpOAuth: true } as const;
const LIB = "apps/backend/src/lib";
const APP = "apps/client/src/app";
const MCP_FILES = [
  `${LIB}/auth-mcp.ts`,
  `${LIB}/auth-mcp-clients.ts`,
  `${LIB}/mcp-guard.ts`,
  "apps/backend/src/routes/mcp-resource.ts",
  `${APP}/.well-known/oauth-authorization-server/auth/route.ts`,
  `${APP}/auth/oauth/continue/page.tsx`,
  `${APP}/auth/oauth/consent/page.tsx`,
  "apps/client/src/components/auth/oauth-continue.tsx",
  "apps/client/src/components/auth/oauth-consent.tsx",
  "apps/client/src/lib/frame-guard.ts",
];

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-mcp-module-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function applyAuth(answers: AuthAnswers, proxy = true): Promise<Ctx> {
  return renderAuth(dir, answers, proxy);
}

function added(ctx: Ctx): string[] {
  return ctx.recorded
    .filter((command) => command.args[0] === "add")
    .map(
      (command) =>
        `${relative(dir, command.cwd)}: ${command.args.slice(1).join(" ")}`,
    );
}

async function present(ctx: Ctx): Promise<string[]> {
  const found: string[] = [];
  for (const path of MCP_FILES) if (await ctx.exists(path)) found.push(path);
  return found;
}

describe("MCP OAuth in the auth module", () => {
  test("off, nothing is written or installed for it", async () => {
    const ctx = await applyAuth({});
    expect(await present(ctx)).toEqual([]);
    expect(added(ctx).join("\n")).not.toContain("@better-auth/mcp");
    expect(await ctx.read(`${LIB}/auth.ts`)).not.toContain("mcpOAuthPlugins");
  });

  test("on without the same-origin proxy, it refuses before writing", async () => {
    await expect(applyAuth(ON, false)).rejects.toThrow(
      "mcpOAuth publishes its sign-in, consent and token endpoints on the web origin",
    );
    expect(await Bun.file(join(dir, LIB, "auth.ts")).exists()).toBe(false);
  });

  test("on, it writes every file, pins the packages and wires auth.ts and the client", async () => {
    const ctx = await applyAuth(ON);
    expect(await present(ctx)).toEqual(MCP_FILES);
    expect(added(ctx)).toContain(
      `apps/backend: @better-auth/mcp@1.7.7 @better-auth/oauth-provider@1.7.7 ${anbaseSpec("@anbase/auth")}`,
    );
    expect(added(ctx)).toContain(
      `apps/client: @better-auth/oauth-provider@1.7.7 ${anbaseSpec("@anbase/auth")}`,
    );
    const config = await ctx.read(`${LIB}/auth.ts`);
    expect(config).toContain('import { mcpOAuthPlugins } from "./auth-mcp";');
    expect(config).toContain(
      "  disabledPaths: [...MCP_OAUTH_DISABLED_PATHS],\n",
    );
    expect(config).toContain("    ...mcpOAuthPlugins,\n");
    expect(config).toContain('errorURL: pageUrl("errorPage", env.WEB_APP_URL)');
    const client = await ctx.read("apps/client/src/lib/auth-client.ts");
    expect(client).toContain(
      'import { oauthProviderClient } from "@better-auth/oauth-provider/client";',
    );
    expect(client).toContain("oauthProviderClient()");
    expect(await ctx.read("apps/backend/src/routes/index.ts")).toContain(
      ".use(mcpResourceRoutes)",
    );
    expect(await ctx.read(".env.example")).toContain(
      "\nMCP_RESOURCE_URL=http://localhost:8080/mcp\n",
    );
  });

  test("the table publishes every OAuth endpoint off the internal mount", async () => {
    const ctx = await applyAuth(ON);
    const table = await ctx.read("packages/shared/sent-links/index.ts");
    for (const [key, published, internal] of [
      [
        "oauthAuthorize",
        "/auth/oauth2/authorize",
        '"/api/auth/oauth2/authorize"',
      ],
      ["oauthToken", "/auth/oauth2/token", '"/api/auth/oauth2/token"'],
      ["oauthRegister", "/auth/oauth2/register", '"/api/auth/oauth2/register"'],
      ["oauthJwks", "/auth/jwks", '"/api/auth/jwks"'],
      [
        "oauthServerMetadata",
        "/.well-known/oauth-authorization-server/auth",
        '"/api/auth/oauth-server-metadata"',
      ],
      ["oauthContinue", "/auth/oauth/continue", "null"],
      ["oauthConsent", "/auth/oauth/consent", "null"],
    ]) {
      expect(table).toContain(
        `  ${key}: {\n    published: "${published}",\n    internal: ${internal},\n  },\n`,
      );
    }
  });

  test("with registration off, no register entry is published", async () => {
    const ctx = await applyAuth({ ...ON, mcpClientRegistration: "none" });
    expect(await ctx.read("packages/shared/sent-links/index.ts")).not.toContain(
      "oauthRegister",
    );
    expect(await ctx.read(`${LIB}/auth-mcp.ts`)).not.toContain(
      "allowDynamicClientRegistration",
    );
  });

  test("a moved prefix moves every published path with it", async () => {
    const ctx = await applyAuth({ ...ON, publishedPrefix: "/account" });
    expect(
      await ctx.exists(
        `${APP}/.well-known/oauth-authorization-server/account/route.ts`,
      ),
    ).toBe(true);
    expect(await ctx.exists(`${APP}/account/oauth/consent/page.tsx`)).toBe(
      true,
    );
    expect(await ctx.read(`${LIB}/auth-mcp.ts`)).toContain(
      `export const MCP_ISSUER = \`\${new URL(env.WEB_APP_URL).origin}/account\`;`,
    );
  });

  test("revert removes the MCP OAuth files", async () => {
    const ctx = await applyAuth(ON);
    await authModule.revert?.(ctx, ON);
    expect(await present(ctx)).toEqual([]);
    expect(await ctx.read(".env.example")).toContain("# MCP_RESOURCE_URL=");
  });
});

describe("naming the MCP OAuth tables", () => {
  for (const answers of [ON, { ...ON, tableNamePrefix: "auth_" }]) {
    test(`with ${JSON.stringify(answers)} the plugins keep better-auth's names`, async () => {
      const source = await (await applyAuth(answers)).read(
        `${LIB}/auth-mcp.ts`,
      );
      expect(source).toContain(
        "  jwt({ jwt: { issuer: MCP_ISSUER } }),\n  deferringResourceSeed(mcp(providerOptions)),",
      );
      expect(source).not.toContain("schema:");
    });
  }

  test("a renamed model reaches the provider's schema option", async () => {
    const ctx = await applyAuth({ ...ON, modelNames: "oauthConsent=grant" });
    expect(await ctx.read(`${LIB}/auth-mcp.ts`)).toContain(
      `  schema: {
    oauthConsent: {
      modelName: "grant",
    },
  },
} satisfies McpOptions;`,
    );
  });
});
