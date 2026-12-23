import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  type ExecResult,
  recordModule,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { BIOME_CONFIG } from "../src/modules/biome";
import devMcpModule from "../src/modules/dev-mcp";
import {
  type DevMcpAnswers,
  resolveDevMcp,
} from "../src/modules/dev-mcp/answers";
import { libIdentifiers } from "../src/modules/dev-mcp/identifiers";
import { ROOT_FROM_LIB } from "../src/modules/dev-mcp/paths";
import {
  devMcpExtensionSeed,
  devMcpLibSource,
} from "../src/modules/dev-mcp/sources";
import { BACKEND_ROUTES_BARREL } from "../src/modules/paths";
import { MODULE_WARNING_CODE } from "../src/modules/warnings";

const LIB = "apps/backend/src/lib/dev-mcp.ts";
const BIOME = join(import.meta.dir, "../../../node_modules/.bin/biome");
const SEED = "apps/backend/src/lib/dev-mcp-app.ts";
const BARREL = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" }));
`;

let dir: string;
let installs: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-dev-mcp-"));
  installs = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function newCtx(): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    exec: async (_cmd, args): Promise<ExecResult> => {
      installs.push(args.join(" "));
      return { stdout: "", stderr: "", exitCode: 0 };
    },
  });
  await ctx.write(BACKEND_ROUTES_BARREL, BARREL);
  await ctx.write("apps/backend/package.json", '{ "name": "@demo/backend" }\n');
  return ctx;
}

async function apply(ctx: Ctx, answers: DevMcpAnswers = {}): Promise<void> {
  await devMcpModule.apply(ctx, answers);
  recordModule(ctx.manifest, devMcpModule.id, devMcpModule.version, answers);
}

function withDb(ctx: Ctx): void {
  recordModule(ctx.manifest, "db", "0.10.1", {});
}

/** The generated gate expression, run against `env` as process.env. */
function enabledFor(lib: string, env: Record<string, string>): boolean {
  const expression = /export const devMcpEnabled = (.+);\n/.exec(lib)?.[1];
  if (expression === undefined) throw new Error("no devMcpEnabled line");
  const evaluate = new Function("process", `return ${expression};`);
  return evaluate({ env }) === true;
}

describe("dev-mcp module", () => {
  test("defaults: gated on DEV_MCP_ENABLED, every tool, loopback only, mounted on the routes barrel", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    const lib = await ctx.read(LIB);
    expect(lib).toContain(
      'export const devMcpEnabled = process.env.DEV_MCP_ENABLED === "true";',
    );
    expect(lib).toContain('path: "/dev-mcp",');
    expect(lib).not.toContain("allowClient:");
    expect(lib).toContain(
      "allowedHosts: DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts,",
    );
    expect(lib).toContain(
      'tools: [\n      "recent_errors",\n      "recent_logs",\n      "list_routes",\n      "db_schema",\n      "query_db",\n      "recent_traces",\n      "typecheck",\n    ],',
    );
    expect(lib).toContain("capacity: 500,\n  ...appDevMcp.logRing,\n};");
    expect(lib).toContain("capacity: 200,\n    ...appDevMcp.recorder,");
    expect(lib).toContain(
      "recorder: createRequestRecorder(recorder),\n    ...appDevMcp.elysia,",
    );
    expect(lib).toContain('version: "0.0.0",\n    ...appDevMcp.info,');
    expect(lib).toContain(
      'dirs: [projectDir("."), projectDir("apps/backend")],',
    );
    expect(lib).toContain('script: "typecheck",');
    expect(lib).toContain("timeoutMs: 300000,");
    expect(lib).toContain('name: "demo-dev",\n    version: "0.0.0",');
    expect(lib).toContain(
      "export const devMcpRoutes = devMcpEnabled ? createDevMcpRoutes() : off;",
    );
    expect(lib).not.toContain("NODE_ENV");
    expect(lib).not.toContain("@anbase/db");
    expect(lib).not.toContain("devDatabase");
    expect(lib).toContain("...appDevMcp.sources,");
    expect(await ctx.read(SEED)).toContain(
      "export const appDevMcp: DevMcpApp = {};",
    );
    const barrel = await ctx.read(BACKEND_ROUTES_BARREL);
    expect(barrel).toContain('import { devMcpRoutes } from "../lib/dev-mcp";');
    expect(barrel).toContain("new Elysia().use(devMcpRoutes).use(appRoutes)");
    expect(await ctx.read(".env.example")).toMatch(/^DEV_MCP_ENABLED=true$/m);
    expect(installs.join("\n")).toContain("@anbase/mcp@^");
    expect(installs.join("\n")).toContain("@anbase/logger@^");
  });

  test("the gate is closed unless the variable is exactly true; NODE_ENV does not open it", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    const lib = await ctx.read(LIB);
    expect(enabledFor(lib, {})).toBe(false);
    expect(enabledFor(lib, { NODE_ENV: "development" })).toBe(false);
    expect(enabledFor(lib, { NODE_ENV: "test" })).toBe(false);
    expect(enabledFor(lib, { DEV_MCP_ENABLED: "1" })).toBe(false);
    expect(enabledFor(lib, { DEV_MCP_ENABLED: "TRUE" })).toBe(false);
    expect(enabledFor(lib, { DEV_MCP_ENABLED: "true" })).toBe(true);
  });

  test("with the db module the database tools get a read-only postgres.js adapter, and the backend depends on the db package", async () => {
    const ctx = await newCtx();
    withDb(ctx);
    await apply(ctx);
    const lib = await ctx.read(LIB);
    expect(lib).toContain(
      'import { createLazySingleton, createPostgresDb } from "@anbase/db";',
    );
    expect(lib).toContain("options: { max: 1 }");
    expect(lib).toContain("devConnection.queryClient.begin((tx) =>");
    expect(lib).toContain("tx.unsafe(text, [], POSTGRES_JS_ONE_STATEMENT)");
    expect(lib).toContain("database: devDatabase,");
    expect(installs.join("\n")).toContain("@anbase/db@^");
  });

  test("answers reach the file", async () => {
    const ctx = await newCtx();
    await apply(ctx, {
      path: "/agent/dev",
      enableEnv: "AGENT_TOOLS",
      tools: ["recent_errors", "typecheck"],
      loopbackOnly: false,
      allowedHosts: "localhost,dev.test",
      logCapacity: 50,
      requestCapacity: 25,
      queryMaxRows: 10,
      queryTimeoutMs: 750,
      typecheckScript: "check:types",
      typecheckDirs: "apps/backend",
      typecheckTimeoutSeconds: 60,
      extensionFile: "",
    });
    const lib = await ctx.read(LIB);
    expect(enabledFor(lib, { AGENT_TOOLS: "true" })).toBe(true);
    expect(enabledFor(lib, { DEV_MCP_ENABLED: "true" })).toBe(false);
    expect(lib).toContain('path: "/agent/dev",');
    expect(lib).toContain('tools: ["recent_errors", "typecheck"],');
    expect(lib).toContain("allowClient: () => true,");
    expect(lib).not.toContain("...appDevMcp");
    expect(lib).toContain('allowedHosts: ["localhost", "dev.test"],');
    expect(lib).toContain("capacity: 25,\n  };");
    expect(lib).toContain("const logRing: LogRingOptions = { capacity: 50 };");
    expect(lib).toContain("queryMaxRows: 10,");
    expect(lib).toContain("queryTimeoutMs: 750,");
    expect(lib).toContain('dirs: [projectDir("apps/backend")],');
    expect(lib).toContain('script: "check:types",');
    expect(lib).toContain("timeoutMs: 60000,");
    expect(lib).not.toContain("appDevMcp");
    expect(await ctx.exists(SEED)).toBe(false);
    expect(await ctx.read(".env.example")).toMatch(/^AGENT_TOOLS=true$/m);
  });

  test("a renamed gate variable leaves .env.example", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    await apply(ctx, { enableEnv: "AGENT_TOOLS" });
    const env = await ctx.read(".env.example");
    expect(env).not.toMatch(/^DEV_MCP_ENABLED=/m);
    expect(env).toMatch(/^AGENT_TOOLS=true$/m);
  });

  test("db applied or removed later rewrites the unedited file", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    withDb(ctx);
    await devMcpModule.onSiblingApplied?.(ctx, {
      id: "db",
      version: "0.10.1",
      answers: {},
    });
    expect(await ctx.read(LIB)).toContain("database: devDatabase,");
    expect(installs.join("\n")).toContain("@anbase/db@^");
    await devMcpModule.onSiblingReverted?.(ctx, {
      id: "db",
      version: "0.10.1",
      answers: {},
    });
    expect(await ctx.read(LIB)).not.toContain("devDatabase");
  });

  test("a changed answer rewrites the unedited file and keeps an edited one", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    await apply(ctx, { queryMaxRows: 20 });
    expect(await ctx.read(LIB)).toContain("queryMaxRows: 20,");
    await ctx.write(LIB, `${await ctx.read(LIB)}// mine\n`, {
      overwrite: true,
    });
    await apply(ctx, { queryMaxRows: 30 });
    expect(await ctx.read(LIB)).toContain("queryMaxRows: 20,");
    expect(ctx.warnings.map((w) => w.code)).toContain(
      MODULE_WARNING_CODE.EDIT_KEPT,
    );
  });

  test("revert deletes the generated file, unmounts it, takes the variable out and keeps the extension file", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    await devMcpModule.revert?.(ctx, {});
    expect(await ctx.exists(LIB)).toBe(false);
    expect(await ctx.read(BACKEND_ROUTES_BARREL)).toBe(BARREL);
    expect(await ctx.exists(SEED)).toBe(true);
    expect(await ctx.read(".env.example")).not.toMatch(/^DEV_MCP_ENABLED=/m);
  });

  test("the seeded file names no package, so removing the module can uninstall @anbase/mcp", () => {
    const seed = devMcpExtensionSeed({
      file: "dev-mcp-app",
      exported: "appDevMcp",
    });
    expect(seed).not.toContain("@anbase/");
  });

  test("refusals: a path under a generated mount, an unknown tool, a directory leaving the project, a bad variable", () => {
    const modules = [
      { ...devMcpModule, answerSpecs: devMcpModule.answerSpecs ?? {} },
    ];
    expect(() => parseAnswers(["dev-mcp.path=/api/auth/dev"], modules)).toThrow(
      "/api/auth",
    );
    expect(() =>
      parseAnswers(["dev-mcp.tools=recent_logs,shell"], modules),
    ).toThrow("dev-mcp.tools");
    expect(() =>
      parseAnswers(["dev-mcp.typecheckDirs=../other"], modules),
    ).toThrow("dev-mcp.typecheckDirs");
    expect(() => parseAnswers(["dev-mcp.typecheckDirs=/etc"], modules)).toThrow(
      "dev-mcp.typecheckDirs",
    );
    expect(() => parseAnswers(["dev-mcp.enableEnv=lower"], modules)).toThrow(
      "dev-mcp.enableEnv",
    );
    expect(() => parseAnswers(["dev-mcp.queryTimeoutMs=10"], modules)).toThrow(
      "dev-mcp.queryTimeoutMs",
    );
    expect(() =>
      parseAnswers(['dev-mcp.typecheckScript=a"b'], modules),
    ).toThrow("dev-mcp.typecheckScript");
  });

  test("every render is laid out as the generated project's biome lays it out, and lints clean", () => {
    const out = join(dir, "renders");
    mkdirSync(out, { recursive: true });
    const config = { ...BIOME_CONFIG, vcs: { enabled: false } };
    writeFileSync(join(out, "biome.json"), JSON.stringify(config));
    const cases: [string, DevMcpAnswers, boolean][] = [
      ["defaults", {}, false],
      ["database", {}, true],
      [
        "custom",
        {
          loopbackOnly: false,
          allowedHosts: "localhost,dev.test",
          tools: ["recent_errors"],
          extensionFile: "",
        },
        true,
      ],
      [
        "long",
        {
          typecheckDirs:
            "apps/backend,packages/db,packages/shared,apps/client,apps/other",
          allowedHosts:
            "a-really-long-hostname.example.test,another-long-hostname.example.test",
        },
        false,
      ],
    ];
    for (const [name, answers, database] of cases) {
      writeFileSync(
        join(out, `${name}.ts`),
        devMcpLibSource(resolveDevMcp(answers, database), "@demo", "demo"),
      );
    }
    writeFileSync(
      join(out, "seed.ts"),
      devMcpExtensionSeed({ file: "dev-mcp-app", exported: "appDevMcp" }),
    );
    const files = [...cases.map(([name]) => `${name}.ts`), "seed.ts"];
    const biome = Bun.spawnSync([BIOME, "check", ...files], { cwd: out });
    expect(biome.stdout.toString() + biome.stderr.toString()).toContain(
      "No fixes applied",
    );
    expect(biome.exitCode).toBe(0);
  });

  test("the extension export may not take any name the generated file declares, uses locally or reads as a global", () => {
    const topLevel = [
      "logs",
      "createLogRing",
      "devDatabase",
      "devConnection",
      "databaseUrl",
      "projectDir",
      "devMcpRoutes",
      "config",
    ];
    const locals = [
      "sources",
      "options",
      "info",
      "recorder",
      "dev",
      "endpoint",
    ];
    const globals = ["process", "URL", "Error", "fileURLToPath"];
    const names = [...topLevel, ...locals, ...globals];
    expect(libIdentifiers()).toEqual(expect.arrayContaining(names));
    for (const name of names) {
      expect(() => resolveDevMcp({ extensionExport: name }, true)).toThrow(
        name,
      );
    }
    expect(
      resolveDevMcp({ extensionExport: "myDevTools" }, true).extension
        ?.exported,
    ).toBe("myDevTools");
  });

  test("the project root is reached from the lib's own directory depth", () => {
    expect(ROOT_FROM_LIB).toBe("../../../..");
  });

  test("revert uninstalls @anbase/db once nothing in the backend imports it", async () => {
    const ctx = await newCtx();
    withDb(ctx);
    await ctx.write(
      "apps/backend/package.json",
      '{ "name": "@demo/backend", "dependencies": { "@anbase/mcp": "^0.4.0", "@anbase/db": "^0.9.2" } }\n',
      { overwrite: true },
    );
    await apply(ctx);
    await devMcpModule.revert?.(ctx, {});
    expect(installs.join("\n")).toContain("remove @anbase/db");
  });

  test("allowedHosts takes a bracketed IPv6 literal", async () => {
    const modules = [
      { ...devMcpModule, answerSpecs: devMcpModule.answerSpecs ?? {} },
    ];
    expect(() =>
      parseAnswers(["dev-mcp.allowedHosts=localhost,[::1],dev.test"], modules),
    ).not.toThrow();
    expect(() => parseAnswers(["dev-mcp.allowedHosts=[::1"], modules)).toThrow(
      "dev-mcp.allowedHosts",
    );
    const ctx = await newCtx();
    await apply(ctx, { allowedHosts: "localhost,[::1]" });
    expect(await ctx.read(LIB)).toContain(
      'allowedHosts: ["localhost", "[::1]"],',
    );
  });

  test("never production-facing: not in any preset and off by default", () => {
    expect(devMcpModule.defaultEnabled).toBe(false);
    expect(devMcpModule.requires).toEqual(["base", "shared", "backend"]);
  });
});
