import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY_OPENINGS, MCP_ENDPOINT_DEFAULTS } from "@anbase/mcp/defaults";
import {
  type Ctx,
  createCtx,
  createLogger,
  type Manifest,
  newManifest,
  recordModule,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { MCP_OAUTH_DEFAULTS } from "../src/modules/auth/mcp-oauth-answers";
import mcpModule from "../src/modules/mcp";
import {
  MCP_LEGACY_OPENINGS,
  MCP_MODULE_DEFAULTS,
  resolveMcp,
} from "../src/modules/mcp/answers";
import {
  mcpLibSource,
  mountMcpRoutes,
  unmountMcpRoutes,
} from "../src/modules/mcp/sources";

const LIB = "apps/backend/src/lib/mcp.ts";
const ROUTES = "apps/backend/src/routes/mcp.ts";
const BARREL = "apps/backend/src/routes/index.ts";
const TOOLS = "apps/backend/src/mcp/tools.ts";
const AUTHENTICATE = "apps/backend/src/mcp/authenticate.ts";

const API: readonly BuiltInModuleId[] = ["base", "anbase", "shared", "backend"];

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-mcp-module-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function diskCtx(): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  return ctx;
}

async function scaffold(
  answers: Record<string, Record<string, unknown>> = {},
  ids: readonly BuiltInModuleId[] = [...API, "mcp"],
): Promise<Ctx> {
  const ctx = await diskCtx();
  await run(ctx, modulesByIds(ids), { answers });
  return ctx;
}

function read(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function manifestWithAuth(authAnswers: Record<string, unknown>): Manifest {
  const manifest = newManifest({
    scope: "@demo",
    appName: "demo",
    preset: "api",
  });
  recordModule(manifest, "auth", "0.26.0", authAnswers);
  return manifest;
}

describe("mcp answers", () => {
  test("default to custom auth on /mcp, the package's result cap and serving 2025-era clients", () => {
    expect(resolveMcp({}, undefined)).toEqual({
      path: "/mcp",
      auth: "custom",
      scopes: [],
      maxResultBytes: 262_144,
      legacy: "serve",
      allowedOriginHosts: [],
      allowedHosts: [],
      dir: "mcp",
    });
  });

  test("every default the package also has comes from @anbase/mcp/defaults", () => {
    expect(MCP_MODULE_DEFAULTS.maxResultBytes).toBe(
      MCP_ENDPOINT_DEFAULTS.maxResultBytes,
    );
    expect(MCP_MODULE_DEFAULTS.path).toBe(MCP_ENDPOINT_DEFAULTS.path);
    expect(MCP_MODULE_DEFAULTS.legacy).toBe(MCP_ENDPOINT_DEFAULTS.legacy);
    expect(MCP_LEGACY_OPENINGS).toBe(LEGACY_OPENINGS);
    expect(MCP_OAUTH_DEFAULTS.mcpResourcePath).toBe(MCP_ENDPOINT_DEFAULTS.path);
  });

  test("allowedHosts takes hostnames and reaches the endpoint", () => {
    expect(() =>
      parseAnswers(["mcp.allowedHosts=Local Host"], modulesByIds(["mcp"])),
    ).toThrow("hostnames");
    const plan = resolveMcp({ allowedHosts: "localhost,127.0.0.1" }, undefined);
    expect(plan.allowedHosts).toEqual(["localhost", "127.0.0.1"]);
    expect(mcpLibSource(plan, "@demo")).toContain(
      '  allowedHosts: ["localhost", "127.0.0.1"],',
    );
  });

  test("a path under /api or a generated mount is refused", () => {
    const modules = modulesByIds(["mcp"]);
    expect(() => parseAnswers(["mcp.path=/api/mcp"], modules)).toThrow(
      "stays off /api",
    );
    expect(() => parseAnswers(["mcp.path=/auth/mcp"], modules)).toThrow(
      "generated routes use",
    );
    expect(parseAnswers(["mcp.path=/agents/mcp"], modules)).toEqual({
      mcp: { path: "/agents/mcp" },
    });
  });

  test("session needs the auth module, mcp-token auth.mcpOAuth, mcp-auth also auth.apiKeys", () => {
    expect(() => resolveMcp({ auth: "session" }, undefined)).toThrow(
      "needs the auth module",
    );
    expect(() =>
      resolveMcp({ auth: "mcp-token" }, manifestWithAuth({})),
    ).toThrow("needs auth.mcpOAuth=true");
    expect(() =>
      resolveMcp({ auth: "mcp-auth" }, manifestWithAuth({ mcpOAuth: true })),
    ).toThrow("needs auth.apiKeys=true");
    const both = manifestWithAuth({ mcpOAuth: true, apiKeys: true });
    expect(resolveMcp({ auth: "mcp-auth" }, both).auth).toBe("mcp-auth");
  });

  test("with token auth the path is auth.mcpResourcePath, and another path is refused", () => {
    const auth = manifestWithAuth({
      mcpOAuth: true,
      mcpResourcePath: "/agent",
    });
    expect(resolveMcp({ auth: "mcp-token" }, auth).path).toBe("/agent");
    expect(() => resolveMcp({ auth: "mcp-token", path: "/mcp" }, auth)).toThrow(
      "differs from auth.mcpResourcePath (/agent)",
    );
  });

  test("scopes must be auth.mcpScopes and need token auth", () => {
    const auth = manifestWithAuth({ mcpOAuth: true, mcpScopes: "read,write" });
    expect(
      resolveMcp({ auth: "mcp-token", scopes: "read" }, auth).scopes,
    ).toEqual(["read"]);
    expect(() =>
      resolveMcp({ auth: "mcp-token", scopes: "admin" }, auth),
    ).toThrow("names admin");
    expect(() => resolveMcp({ scopes: "read" }, undefined)).toThrow(
      "scopes apply to auth=mcp-token",
    );
  });
});

describe("mcp sources", () => {
  const plan = resolveMcp({}, undefined);

  test("the endpoint takes each answer and spreads the project's mcpApp last", () => {
    const source = mcpLibSource(
      {
        ...plan,
        maxResultBytes: 1024,
        legacy: "reject",
        allowedOriginHosts: ["app.example"],
      },
      "@demo",
    );
    expect(source).toContain('import { config } from "@demo/shared/config";');
    expect(source).toContain(
      'import { authenticate, type McpCaller } from "../mcp/authenticate";',
    );
    expect(source).toContain("  maxResultBytes: 1024,");
    expect(source).toContain('  legacy: "reject",');
    expect(source).toContain('  allowedOriginHosts: ["app.example"],');
    expect(source.indexOf("...mcpApp")).toBeGreaterThan(
      source.indexOf("allowedOriginHosts"),
    );
  });

  test("the project's mcpApp may set every endpoint option, the logger included", () => {
    const source = mcpLibSource(plan, "@demo");
    expect(source).toContain(
      'Partial<Omit<McpEndpointConfig<McpCaller>, "info" | "tools">>',
    );
  });

  test("a token refusal answers with a coded body next to the challenge", () => {
    const token = mcpLibSource({ ...plan, auth: "mcp-token" }, "@demo");
    expect(token).toContain(
      'import { createMcpEndpoint, type McpEndpointConfig, refusalResponse } from "@anbase/mcp/http";',
    );
    expect(token).toContain("    code: result.refusal,");
    expect(token).toContain("    wwwAuthenticate: result.wwwAuthenticate,");
  });

  test("each auth mode reads its own check", () => {
    const token = mcpLibSource(
      { ...plan, auth: "mcp-token", scopes: ["read"] },
      "@demo",
    );
    expect(token).toContain('import { mcpGuard } from "./mcp-guard";');
    expect(token).toContain(
      'const REQUIRED_SCOPES: readonly string[] = ["read"];',
    );
    const both = mcpLibSource({ ...plan, auth: "mcp-auth" }, "@demo");
    expect(both).toContain(
      "createMcpAuth({ apiKeys: createApiKeyVerifierAdapter(logger) })",
    );
    const session = mcpLibSource({ ...plan, auth: "session" }, "@demo");
    expect(session).toContain(
      "auth.api.getSession({ headers: request.headers })",
    );
  });

  test("mounting is idempotent and unmounting restores the barrel", () => {
    const barrel = `import { Elysia } from "elysia";

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;
    const mounted = mountMcpRoutes(barrel);
    expect(mounted).toContain('import { mcpRoutes } from "./mcp";');
    expect(mounted).toContain("new Elysia().use(mcpRoutes).get(");
    expect(mountMcpRoutes(mounted ?? "")).toBe(mounted);
    expect(unmountMcpRoutes(mounted ?? "")).toBe(barrel);
    expect(mountMcpRoutes("export const routes = buildRoutes();")).toBeNull();
  });

  test("unmounting also undoes the mount as biome lays out a longer chain", () => {
    const formatted = `import { Elysia } from "elysia";
import { appRoutes } from "./app";
import { mcpRoutes } from "./mcp";

export const routes = new Elysia()
  .use(mcpRoutes)
  .use(appRoutes)
  .get("/healthz", () => ({ status: "ok" }));
`;
    expect(unmountMcpRoutes(formatted)).toBe(`import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia()
  .use(appRoutes)
  .get("/healthz", () => ({ status: "ok" }));
`);
  });
});

describe("mcp module on a project", () => {
  test("defaults write the endpoint, the route, both seeds and the mount", async () => {
    await scaffold();
    expect(read(ROUTES)).toContain(
      'mcpElysiaPlugin(mcpEndpoint, { path: "/mcp" })',
    );
    expect(read(LIB)).toContain("createMcpEndpoint<McpCaller>({");
    expect(read(TOOLS)).toContain('info: { name: "demo", version: "0.0.0" },');
    expect(read(AUTHENTICATE)).toContain("= () => null;");
    expect(read(BARREL)).toContain(".use(mcpRoutes)");
  });

  test("answers change the route and the endpoint", async () => {
    await scaffold({
      mcp: { path: "/agents/mcp", maxResultBytes: 4096, dir: "agent" },
    });
    expect(read(ROUTES)).toContain('{ path: "/agents/mcp" }');
    expect(read(LIB)).toContain("  maxResultBytes: 4096,");
    expect(read(LIB)).toContain('from "../agent/tools";');
    expect(existsSync(join(dir, "apps/backend/src/agent/tools.ts"))).toBe(true);
  });

  test("a re-apply with a new path rewrites the unedited route and keeps an edited one", async () => {
    const ctx = await scaffold();
    await mcpModule.apply(ctx, { path: "/agents" });
    expect(read(ROUTES)).toContain('{ path: "/agents" }');

    writeFileSync(join(dir, ROUTES), `${read(ROUTES)}// mine\n`);
    const again = await diskCtx();
    recordModule(again.manifest, "mcp", mcpModule.version, { path: "/agents" });
    await mcpModule.apply(again, { path: "/elsewhere" });
    expect(read(ROUTES)).toContain("// mine");
    expect(read(ROUTES)).toContain('{ path: "/agents" }');
  });

  test("anbase upgrade's render ctx renders every file with no command run", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    await run(ctx, modulesByIds([...API, "mcp"]), {});
    expect(await ctx.read(ROUTES)).toContain('{ path: "/mcp" }');
    expect(await ctx.read(LIB)).toContain("createMcpEndpoint<McpCaller>({");
    expect(await ctx.exists(TOOLS)).toBe(true);
  });

  test("revert keeps an edited generated file and its mount, and warns", async () => {
    const ctx = await scaffold();
    writeFileSync(join(dir, ROUTES), `${read(ROUTES)}// mine\n`);
    await mcpModule.revert?.(ctx, {});
    expect(read(ROUTES)).toContain("// mine");
    expect(read(BARREL)).toContain("mcpRoutes");
    expect(existsSync(join(dir, LIB))).toBe(false);
  });

  test("revert removes the generated files and the mount, and keeps the seeds", async () => {
    const ctx = await scaffold();
    await mcpModule.revert?.(ctx, {});
    expect(existsSync(join(dir, LIB))).toBe(false);
    expect(existsSync(join(dir, ROUTES))).toBe(false);
    expect(read(BARREL)).not.toContain("mcpRoutes");
    expect(existsSync(join(dir, TOOLS))).toBe(true);
  });

  test("token auth before auth is refused before anything is written", async () => {
    const ctx = await diskCtx();
    await run(ctx, modulesByIds(API), {});
    await expect(
      mcpModule.apply(await diskCtx(), { auth: "mcp-token" }),
    ).rejects.toThrow("needs the auth module");
    expect(existsSync(join(dir, LIB))).toBe(false);
  });

  test("auth applied after mcp moves a token route to auth.mcpResourcePath", async () => {
    const ctx = await scaffold();
    recordModule(ctx.manifest, "auth", "0.26.0", {
      mcpOAuth: true,
      mcpResourcePath: "/agent",
    });
    await mcpModule.apply(ctx, { auth: "mcp-token" });
    recordModule(ctx.manifest, "mcp", mcpModule.version, { auth: "mcp-token" });
    expect(read(ROUTES)).toContain('{ path: "/agent" }');

    recordModule(ctx.manifest, "auth", "0.26.0", {
      mcpOAuth: true,
      mcpResourcePath: "/tools",
    });
    await mcpModule.onSiblingApplied?.(ctx, {
      id: "auth",
      version: "0.26.0",
      answers: { mcpOAuth: true, mcpResourcePath: "/tools" },
    });
    expect(read(ROUTES)).toContain('{ path: "/tools" }');
  });

  test("checkRender refuses removing auth under a mode that needs it", () => {
    const after = manifestWithAuth({});
    recordModule(after, "mcp", "0.1.0", { auth: "session" });
    delete after.modules.auth;
    const view = { manifest: after } as Parameters<
      NonNullable<typeof mcpModule.checkRender>
    >[0]["after"];
    expect(() =>
      mcpModule.checkRender?.({ before: view, after: view, applying: false }),
    ).toThrow("needs the auth module");
  });
});
