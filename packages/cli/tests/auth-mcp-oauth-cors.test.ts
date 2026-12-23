import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import { resolveMcpOAuth } from "../src/modules/auth/mcp-oauth-plan";
import { SENT_LINK_ROUTE } from "../src/modules/auth/sent-links";
import { CALLBACK, grant, json, nextAddress, RESOURCE } from "./auth-mcp-flow";
import { createMcpRuntime, type McpRuntime } from "./auth-mcp-harness";
import { renderAuth } from "./auth-mcp-render";

const ON = { mcpOAuth: true } as const;
const INSPECTOR = "http://localhost:6274";
const CORS_ON = { ...ON, mcpCorsOrigins: INSPECTOR } as const;
const METADATA = "/.well-known/oauth-authorization-server/auth";
const METADATA_ROUTE = `apps/client/src/app${METADATA}/route.ts`;
const CATCH_ALL = "apps/client/src/app/auth/[...link]/route.ts";
const PROXY = "apps/client/src/lib/sent-link-proxy.ts";

describe("mcpCors answers", () => {
  test("off by default; with origins, the metadata, register and token entries", () => {
    expect(resolveMcpOAuth(ON)?.cors).toBeNull();
    expect(resolveMcpOAuth(CORS_ON)?.cors).toEqual({
      links: ["oauthServerMetadata", "oauthRegister", "oauthToken"],
      origins: [INSPECTOR],
      allowedHeaders: ["authorization", "content-type", "mcp-protocol-version"],
      maxAgeSeconds: 600,
    });
  });

  test("endpoints, headers and max age are answers; register follows registration", () => {
    const cors = resolveMcpOAuth({
      ...CORS_ON,
      mcpCorsOrigins: "*",
      mcpCorsEndpoints: ["token", "revoke", "register"],
      mcpCorsHeaders: "content-type",
      mcpCorsMaxAgeSeconds: 60,
      mcpClientRegistration: "none",
    })?.cors;
    expect(cors).toEqual({
      links: ["oauthToken", "oauthRevoke"],
      origins: ["*"],
      allowedHeaders: ["content-type"],
      maxAgeSeconds: 60,
    });
  });

  test("--answer refuses * mixed with origins, paths, authorize and bad limits", () => {
    const modules = modulesByIds(["auth"]);
    const parse = (answer: string) => () => parseAnswers([answer], modules);
    expect(parse(`auth.mcpCorsOrigins=*,${INSPECTOR}`)).toThrow(
      "* for any origin",
    );
    expect(parse("auth.mcpCorsOrigins=https://a.example/x")).toThrow(
      "* for any origin",
    );
    expect(parse("auth.mcpCorsEndpoints=authorize")).toThrow();
    expect(parse("auth.mcpCorsHeaders=Content Type")).toThrow("header names");
    expect(parse("auth.mcpCorsMaxAgeSeconds=-1")).toThrow();
    expect(() => resolveMcpOAuth({ ...ON, mcpCorsEndpoints: [] })).toThrow(
      "mcpCorsEndpoints must list one or more",
    );
  });
});

describe("mcpCors render", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-auth-mcp-cors-"));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("default: the routes and the forwarder are as before, with no OPTIONS", async () => {
    const ctx = await renderAuth(join(dir, "off"), ON);
    expect(await ctx.read(CATCH_ALL)).toBe(SENT_LINK_ROUTE);
    expect(await ctx.read(METADATA_ROUTE)).toBe(
      'import { forwardSentLink } from "@/lib/sent-link-proxy";\n\nexport const GET = forwardSentLink;\n',
    );
    expect(await ctx.read(PROXY)).not.toContain("OAUTH_CORS");
  });

  test("clearing mcpCorsOrigins renders the routes and the forwarder exactly as the default", async () => {
    const off = await renderAuth(join(dir, "cleared-off"), ON);
    const cleared = await renderAuth(join(dir, "cleared"), {
      ...CORS_ON,
      mcpCorsOrigins: "",
    });
    for (const path of [CATCH_ALL, METADATA_ROUTE, PROXY]) {
      expect(await cleared.read(path)).toBe(await off.read(path));
    }
  });

  test("the default max age is left to the forwarder; another one is written", async () => {
    const atDefault = await renderAuth(join(dir, "age-default"), CORS_ON);
    expect(await atDefault.read(PROXY)).not.toContain("maxAgeSeconds");
    const moved = await renderAuth(join(dir, "age-moved"), {
      ...CORS_ON,
      mcpCorsMaxAgeSeconds: 60,
    });
    expect(await moved.read(PROXY)).toContain("  maxAgeSeconds: 60,\n");
  });

  test("with origins: both routes take OPTIONS and the forwarder gets the plan", async () => {
    const ctx = await renderAuth(join(dir, "on"), CORS_ON);
    expect(await ctx.read(CATCH_ALL)).toBe(
      `${SENT_LINK_ROUTE}export const OPTIONS = forwardSentLink;\n`,
    );
    expect(await ctx.read(METADATA_ROUTE)).toContain(
      "export const OPTIONS = forwardSentLink;",
    );
    const proxy = await ctx.read(PROXY);
    expect(proxy).toContain(`  origins: ["${INSPECTOR}"],`);
    expect(proxy).toContain(
      '  links: ["oauthServerMetadata", "oauthRegister", "oauthToken"],',
    );
    expect(proxy).toContain("    cors: OAUTH_CORS,\n");
  });
});

describe("mcpCors runtime", () => {
  let runtime: McpRuntime;

  beforeAll(async () => {
    runtime = await createMcpRuntime(CORS_ON);
  });

  afterAll(() => {
    runtime.cleanup();
  });

  function preflight(path: string, method: string, origin = INSPECTOR) {
    return runtime.web(path, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": method,
        "access-control-request-headers": "content-type,mcp-protocol-version",
      },
    });
  }

  test("metadata, registration and token answer an allowed origin's preflight", async () => {
    for (const [path, method] of [
      [METADATA, "GET"],
      ["/auth/oauth2/register", "POST"],
      ["/auth/oauth2/token", "POST"],
    ] as const) {
      const response = await preflight(path, method);
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe(
        INSPECTOR,
      );
      expect(response.headers.get("access-control-allow-headers")).toContain(
        "mcp-protocol-version",
      );
      expect(
        response.headers.get("access-control-allow-credentials"),
      ).toBeNull();
    }
  });

  test("a cross-origin registration succeeds with a client_id the script can read", async () => {
    const metadata = await runtime.web(METADATA, {
      headers: { origin: INSPECTOR },
    });
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get("access-control-allow-origin")).toBe(INSPECTOR);
    const registered = await runtime.web("/auth/oauth2/register", {
      method: "POST",
      headers: {
        origin: INSPECTOR,
        "content-type": "application/json",
        "x-forwarded-for": nextAddress(),
      },
      body: JSON.stringify({
        client_name: "Browser client",
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
      }),
    });
    const body = await json(registered);
    expect({
      ok: registered.ok,
      allow: registered.headers.get("access-control-allow-origin"),
      clientId: typeof body.client_id,
    }).toEqual({ ok: true, allow: INSPECTOR, clientId: "string" });
  });

  test("a cross-origin token exchange returns the tokens with the allow header", async () => {
    const issued = await grant(runtime, "cors-token@example.com");
    const response = await runtime.web("/auth/oauth2/token", {
      method: "POST",
      headers: {
        origin: INSPECTOR,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: issued.code,
        code_verifier: issued.verifier,
        client_id: issued.clientId,
        redirect_uri: CALLBACK,
        resource: RESOURCE,
      }),
    });
    const body = await json(response);
    expect({
      status: response.status,
      allow: response.headers.get("access-control-allow-origin"),
      token: typeof body.access_token,
    }).toEqual({ status: 200, allow: INSPECTOR, token: "string" });
  });

  test("authorize never answers cross-origin, and other origins get no allow header", async () => {
    const authorize = await preflight("/auth/oauth2/authorize", "GET");
    expect(authorize.headers.get("access-control-allow-origin")).toBeNull();
    const other = await preflight(
      "/auth/oauth2/token",
      "POST",
      "https://evil.example",
    );
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
    expect(other.status).toBe(405);
  });
});
