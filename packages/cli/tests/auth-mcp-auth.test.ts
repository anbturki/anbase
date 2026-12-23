import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiKeyFormat } from "@anbase/auth";
import type { AuthAnswers } from "../src/modules/auth";
import { MCP_AUTH_SOURCE } from "../src/modules/auth/mcp-auth-source";
import { grant, json, redeem, signUp } from "./auth-mcp-flow";
import {
  createMcpRuntime,
  type Json,
  type McpRuntime,
  WEB,
} from "./auth-mcp-harness";
import { renderAuth } from "./auth-mcp-render";
import { createProject, type Project } from "./auth-schema-project";

const MCP_AUTH = "apps/backend/src/lib/mcp-auth.ts";
const BOTH = {
  mcpOAuth: true,
  apiKeys: true,
  apiKeyScopes: "read,write",
  apiKeyDefaultScopes: "read",
} as const satisfies AuthAnswers;
const METADATA =
  'resource_metadata="http://localhost:8080/.well-known/oauth-protected-resource/mcp"';
const quietLogger = { warn: () => undefined };

describe("which projects get mcp-auth.ts", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-mcp-auth-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("with auth.mcpOAuth and auth.apiKeys both on, it is written", async () => {
    const ctx = await renderAuth(dir, BOTH);
    expect(await ctx.read(MCP_AUTH)).toBe(MCP_AUTH_SOURCE);
  });

  test("with only auth.mcpOAuth, it is not", async () => {
    const ctx = await renderAuth(dir, { mcpOAuth: true });
    expect(await ctx.exists(MCP_AUTH)).toBe(false);
  });

  test("with only auth.apiKeys, it is not", async () => {
    const ctx = await renderAuth(dir, { apiKeys: true });
    expect(await ctx.exists(MCP_AUTH)).toBe(false);
  });
});

describe("mcp-auth.ts follows the answers on anbase upgrade", () => {
  let project: Project;
  beforeEach(() => {
    project = createProject();
  });
  afterEach(() => project.cleanup());

  test("written once the second answer turns on, in either order, and deleted when one turns off", async () => {
    await project.init();
    expect(
      await project.add("client", ["client.sameOriginApiProxy=true"]),
    ).toBe(0);
    const exists = () => MCP_AUTH in project.tree();
    expect(await project.upgrade(["auth.mcpOAuth=true"], true)).toBe(0);
    expect(exists()).toBe(false);
    expect(await project.upgrade(["auth.apiKeys=true"], true)).toBe(0);
    expect(project.read(MCP_AUTH)).toBe(MCP_AUTH_SOURCE);
    expect(await project.upgrade(["auth.mcpOAuth=false"], true)).toBe(0);
    expect(exists()).toBe(false);
    expect(await project.upgrade(["auth.mcpOAuth=true"], true)).toBe(0);
    expect(exists()).toBe(true);
    expect(await project.upgrade(["auth.apiKeys=false"], true)).toBe(0);
    expect(exists()).toBe(false);
  });
});

interface McpAuthResultLike {
  readonly ok: boolean;
  readonly principal?: Json;
  readonly method?: string;
  readonly refusal?: string;
  readonly status?: number;
  readonly wwwAuthenticate?: string;
}

interface McpAuthLike {
  authenticate(
    source: Headers,
    options?: {
      scopes?: string[];
      apiKeyScopes?: string[];
      methods?: string[];
    },
  ): Promise<McpAuthResultLike>;
}

function isMcpAuth(value: unknown): value is McpAuthLike {
  return typeof value === "object" && value !== null && "authenticate" in value;
}

let runtime: McpRuntime;
let mcpAuth: McpAuthLike;
let accessToken = "";
let tokenUser = "";
let apiKey = "";
let keyUser = "";

function bearer(token: string): Headers {
  return new Headers({ authorization: `Bearer ${token}` });
}

async function createKey(cookie: string): Promise<string> {
  const response = await runtime.api("/api-key/create", {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB, cookie },
    body: JSON.stringify({ name: "agent" }),
  });
  return String((await json(response)).key);
}

beforeAll(async () => {
  runtime = await createMcpRuntime(BOTH);
  const lib = await runtime.importLib("mcp-auth.ts");
  const keys = await runtime.importLib("api-key-verifier.ts");
  if (typeof lib.createMcpAuth !== "function")
    throw new Error("no createMcpAuth");
  if (typeof keys.createApiKeyVerifierAdapter !== "function") {
    throw new Error("no verifier factory");
  }
  const made: unknown = lib.createMcpAuth({
    apiKeys: keys.createApiKeyVerifierAdapter(quietLogger),
  });
  if (!isMcpAuth(made)) throw new Error("createMcpAuth returned no check");
  mcpAuth = made;
  const issued = await grant(runtime, "oauth@example.com");
  const tokens = await json(
    await redeem(runtime, {
      grant_type: "authorization_code",
      code: issued.code,
      code_verifier: issued.verifier,
      client_id: issued.clientId,
    }),
  );
  accessToken = String(tokens.access_token);
  tokenUser = issued.userId;
  const holder = await signUp(runtime, "key@example.com");
  keyUser = holder.userId;
  apiKey = await createKey(holder.cookie);
});

afterAll(() => runtime.cleanup());

describe("one MCP endpoint, an OAuth access token or an API key", () => {
  test("an access token authenticates through the OAuth guard", async () => {
    const result = await mcpAuth.authenticate(bearer(accessToken), {
      scopes: ["read"],
    });
    expect({
      ok: result.ok,
      method: result.principal?.method,
      userId: result.principal?.userId,
      scopes: result.principal?.scopes,
    }).toEqual({
      ok: true,
      method: "oauth",
      userId: tokenUser,
      scopes: ["read", "offline_access"],
    });
  });

  test("an API key authenticates through the key verifier", async () => {
    const result = await mcpAuth.authenticate(bearer(apiKey), {
      scopes: ["read"],
    });
    expect({
      ok: result.ok,
      method: result.principal?.method,
      userId: result.principal?.userId,
      organizationId: result.principal?.organizationId,
      scopes: result.principal?.scopes,
    }).toEqual({
      ok: true,
      method: "api-key",
      userId: keyUser,
      organizationId: null,
      scopes: ["read"],
    });
  });

  test("a key without the scope is 403 insufficient_scope, with the resource metadata", async () => {
    const result = await mcpAuth.authenticate(bearer(apiKey), {
      scopes: ["write"],
    });
    expect({
      ok: result.ok,
      method: result.method,
      refusal: result.refusal,
      status: result.status,
    }).toEqual({
      ok: false,
      method: "api-key",
      refusal: "insufficient_scope",
      status: 403,
    });
    expect(result.wwwAuthenticate).toBe(
      `Bearer error="insufficient_scope", scope="write", ${METADATA}, error_description="The API key lacks a scope this request needs."`,
    );
  });

  test("apiKeyScopes checks the key against its own scopes", async () => {
    const result = await mcpAuth.authenticate(bearer(apiKey), {
      scopes: ["write"],
      apiKeyScopes: ["read"],
    });
    expect(result.ok).toBe(true);
  });

  test("a well-formed key the store lacks is refused as a key, never tried as a token", async () => {
    const prefix = apiKey.slice(0, apiKey.indexOf("_") + 1);
    const unknown = createApiKeyFormat({ prefix }).generate();
    const result = await mcpAuth.authenticate(bearer(unknown));
    expect({
      method: result.method,
      refusal: result.refusal,
      status: result.status,
      challenge: result.wwwAuthenticate,
    }).toEqual({
      method: "api-key",
      refusal: "unknown",
      status: 401,
      challenge: `Bearer error="invalid_token", ${METADATA}, error_description="The API key is not valid."`,
    });
  });

  test("a key with a broken checksum is not a key, so the OAuth guard refuses it", async () => {
    const last = apiKey.endsWith("0") ? "1" : "0";
    const result = await mcpAuth.authenticate(
      bearer(`${apiKey.slice(0, -1)}${last}`),
    );
    expect({ method: result.method, refusal: result.refusal }).toEqual({
      method: "oauth",
      refusal: "invalid",
    });
  });

  test("no token gets the OAuth challenge an MCP client follows to sign in", async () => {
    const result = await mcpAuth.authenticate(new Headers());
    expect({
      method: result.method,
      refusal: result.refusal,
      status: result.status,
      challenge: result.wwwAuthenticate,
    }).toEqual({
      method: "oauth",
      refusal: "missing",
      status: 401,
      challenge: `Bearer ${METADATA}`,
    });
  });

  test("methods limits what an endpoint takes", async () => {
    const tokensOnly = await mcpAuth.authenticate(bearer(apiKey), {
      methods: ["oauth"],
    });
    const keysOnly = await mcpAuth.authenticate(bearer(accessToken), {
      methods: ["api-key"],
    });
    const nothing = await mcpAuth.authenticate(new Headers(), {
      methods: ["api-key"],
    });
    expect([
      [tokensOnly.method, tokensOnly.refusal],
      [keysOnly.method, keysOnly.refusal],
      [nothing.method, nothing.refusal, nothing.wwwAuthenticate],
    ]).toEqual([
      ["oauth", "invalid"],
      ["api-key", "malformed"],
      ["api-key", "missing", `Bearer ${METADATA}`],
    ]);
  });

  test("an empty methods list is a programming error", async () => {
    await expect(
      mcpAuth.authenticate(new Headers(), { methods: [] }),
    ).rejects.toThrow("methods must name one of oauth, api-key.");
  });
});
