import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  type ExecResult,
  recordModule,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import openapiModule from "../src/modules/openapi";
import {
  type OpenapiAnswers,
  resolveOpenapi,
} from "../src/modules/openapi/answers";
import { BACKEND_ROUTES_BARREL } from "../src/modules/paths";
import { MODULE_WARNING_CODE } from "../src/modules/warnings";

const LIB = "apps/backend/src/lib/openapi.ts";
const SEED = "apps/backend/src/lib/openapi-app.ts";
const BARREL = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" }));
`;

let dir: string;
let installs: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-openapi-"));
  installs = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function newCtx(sub = ""): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: join(dir, sub),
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

/** The generated `enabled:` expression, run against `env` as process.env. */
function enabledFor(lib: string, env: Record<string, string>): boolean {
  const expression = /enabled: (.+),\n/.exec(lib)?.[1];
  if (expression === undefined) throw new Error("no enabled: line");
  const evaluate = new Function("process", `return ${expression};`);
  return evaluate({ env }) === true;
}

/** The generated `exclude:` value, run with the extension's own `exclude`. */
function excludeFor(lib: string, own: unknown): unknown {
  const excluded = /const EXCLUDED_PATHS: string\[\] = (.+);\n/.exec(lib)?.[1];
  const value = /\n {2}exclude: (.+),\n/.exec(lib)?.[1];
  if (excluded === undefined || value === undefined) {
    throw new Error("no exclude in the generated file");
  }
  const evaluate = new Function(
    "exclude",
    `const EXCLUDED_PATHS = ${excluded}; return ${value};`,
  );
  return evaluate(own);
}

function withAuth(ctx: Ctx): void {
  recordModule(ctx.manifest, "auth", "0.27.0", {});
}

async function apply(ctx: Ctx, answers: OpenapiAnswers = {}): Promise<void> {
  await openapiModule.apply(ctx, answers);
  recordModule(ctx.manifest, openapiModule.id, openapiModule.version, answers);
}

describe("openapi module", () => {
  test("defaults: the document at /openapi/json, Scalar at /openapi, gated on OPENAPI_ENABLED, mounted first", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    const lib = await ctx.read(LIB);
    expect(lib).toContain('import { openapi } from "@elysia/openapi";');
    expect(lib).not.toContain("@demo/shared/config");
    expect(lib).toContain(
      'enabled: process.env.OPENAPI_ENABLED === "true" || process.env.NODE_ENV === "test",',
    );
    expect(lib).toContain('path: "/openapi",');
    expect(lib).toContain('specPath: "/openapi/json",');
    expect(lib).toContain('provider: "scalar",');
    expect(lib).toContain('title: "demo",');
    expect(lib).toContain("mapJsonSchema: { zod: z.toJSONSchema },");
    expect(lib).toContain(
      "const { documentation, exclude, ...options } = appOpenapi;",
    );
    expect(await ctx.read(SEED)).toContain(
      "export const appOpenapi: Partial<ElysiaOpenAPIConfig<boolean, string>> = {};",
    );
    const barrel = await ctx.read(BACKEND_ROUTES_BARREL);
    expect(barrel).toContain(
      "export const routes = new Elysia().use(openapiRoutes).use(appRoutes)",
    );
    expect(barrel).toContain('import { openapiRoutes } from "../lib/openapi";');
    expect(await ctx.read(".env.example")).toContain("OPENAPI_ENABLED=true");
    expect(installs.join("\n")).toContain("@elysia/openapi@^1.4.16");
  });

  test("the default gate is closed in a deploy: unset, development or production NODE_ENV serves nothing", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    const lib = await ctx.read(LIB);
    expect(enabledFor(lib, {})).toBe(false);
    expect(enabledFor(lib, { NODE_ENV: "development" })).toBe(false);
    expect(enabledFor(lib, { NODE_ENV: "production" })).toBe(false);
    expect(enabledFor(lib, { OPENAPI_ENABLED: "false" })).toBe(false);
    expect(enabledFor(lib, { OPENAPI_ENABLED: "true" })).toBe(true);
    expect(enabledFor(lib, { NODE_ENV: "test" })).toBe(true);
  });

  test("enableEnv names the variable; production=true serves everywhere and leaves .env.example alone", async () => {
    const ctx = await newCtx();
    await apply(ctx, { enableEnv: "API_DOCS" });
    const lib = await ctx.read(LIB);
    expect(enabledFor(lib, { API_DOCS: "true" })).toBe(true);
    expect(enabledFor(lib, { OPENAPI_ENABLED: "true" })).toBe(false);
    expect(await ctx.read(".env.example")).toContain("API_DOCS=true");

    await apply(ctx, { enableEnv: "API_DOCS", production: true });
    const always = await ctx.read(LIB);
    expect(always).toContain("enabled: true,");
    expect(enabledFor(always, {})).toBe(true);
    expect(await ctx.read(".env.example")).not.toMatch(/^API_DOCS=/m);
  });

  test("answers reach the options: ui, title, version, description, specPath, excludePaths", async () => {
    const ctx = await newCtx();
    withAuth(ctx);
    await apply(ctx, {
      ui: "none",
      title: "Billing API",
      version: "2.1.0",
      description: "Invoices and payments.",
      path: "/docs",
      specPath: "/docs/openapi.json",
      excludePaths: "/internal/:id,/metrics",
      extensionFile: "",
    });
    const lib = await ctx.read(LIB);
    expect(lib).toContain("provider: null,");
    expect(lib).toContain('title: "Billing API",');
    expect(lib).toContain('version: "2.1.0",');
    expect(lib).toContain('description: "Invoices and payments.",');
    expect(lib).toContain('specPath: "/docs/openapi.json",');
    expect(lib).toContain(
      'const EXCLUDED_PATHS: string[] = ["/api/auth/*", "/internal/:id", "/metrics"];',
    );
    expect(lib).toContain("exclude: { paths: EXCLUDED_PATHS },");
  });

  test("the auth catch-all is left out only while auth is applied and excludeAuthCatchAll is on", async () => {
    const noAuth = await newCtx();
    await apply(noAuth, { extensionFile: "" });
    expect(await noAuth.read(LIB)).not.toContain("/api/auth/*");
    expect(await noAuth.read(LIB)).not.toContain("exclude:");

    const kept = await newCtx("kept");
    withAuth(kept);
    await apply(kept, { extensionFile: "", excludeAuthCatchAll: false });
    expect(await kept.read(LIB)).not.toContain("/api/auth/*");

    const excluded = await newCtx("excluded");
    withAuth(excluded);
    await apply(excluded, { extensionFile: "" });
    expect(await excluded.read(LIB)).toContain(
      'const EXCLUDED_PATHS: string[] = ["/api/auth/*"];',
    );
  });

  test("auth applied or removed later rewrites the unedited file", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    expect(await ctx.read(LIB)).not.toContain("/api/auth/*");
    withAuth(ctx);
    await openapiModule.onSiblingApplied?.(ctx, {
      id: "auth",
      version: "0.27.0",
      answers: {},
    });
    expect(await ctx.read(LIB)).toContain("/api/auth/*");
    await openapiModule.onSiblingReverted?.(ctx, {
      id: "auth",
      version: "0.27.0",
      answers: {},
    });
    expect(await ctx.read(LIB)).not.toContain("/api/auth/*");
  });

  test("an extension's own exclude.paths join the generated ones instead of replacing them", async () => {
    const ctx = await newCtx();
    withAuth(ctx);
    await apply(ctx, { excludePaths: "/metrics" });
    const lib = await ctx.read(LIB);
    expect(excludeFor(lib, { paths: ["/internal"], tags: ["x"] })).toEqual({
      paths: ["/api/auth/*", "/metrics", "/internal"],
      tags: ["x"],
    });
    expect(excludeFor(lib, { paths: "/one" })).toEqual({
      paths: ["/api/auth/*", "/metrics", "/one"],
    });
    expect(excludeFor(lib, undefined)).toEqual({
      paths: ["/api/auth/*", "/metrics"],
    });
  });

  test("extensionFile empty writes no options file", async () => {
    const ctx = await newCtx();
    await apply(ctx, { extensionFile: "" });
    expect(await ctx.exists(SEED)).toBe(false);
    const lib = await ctx.read(LIB);
    expect(lib).not.toContain("appOpenapi");
    expect(lib).toContain("documentation: {\n    info: {");
  });

  test("a changed answer rewrites the unedited file and keeps an edited one", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    await apply(ctx, { ui: "swagger-ui" });
    expect(await ctx.read(LIB)).toContain('provider: "swagger-ui",');

    await ctx.write(LIB, `${await ctx.read(LIB)}// mine\n`, {
      overwrite: true,
    });
    await apply(ctx, { ui: "none" });
    expect(await ctx.read(LIB)).toContain('provider: "swagger-ui",');
    expect(ctx.warnings.map((w) => w.code)).toContain(
      MODULE_WARNING_CODE.EDIT_KEPT,
    );
  });

  test("revert deletes the generated file, unmounts it and keeps the options file", async () => {
    const ctx = await newCtx();
    await apply(ctx);
    await openapiModule.revert?.(ctx, {});
    expect(await ctx.exists(LIB)).toBe(false);
    expect(await ctx.read(BACKEND_ROUTES_BARREL)).toBe(BARREL);
    expect(await ctx.exists(SEED)).toBe(true);
    expect(await ctx.read(".env.example")).not.toMatch(/^OPENAPI_ENABLED=/m);
  });

  test("refusals: a document path equal to the page, a path under a generated mount, unsafe text, a bad variable", () => {
    expect(() =>
      resolveOpenapi({ path: "/docs", specPath: "/docs" }, "demo", false),
    ).toThrow("specPath /docs is the page's own path");
    const specs = openapiModule.answerSpecs ?? {};
    const modules = [{ ...openapiModule, answerSpecs: specs }];
    expect(() =>
      parseAnswers(["openapi.path=/api/auth/docs"], modules),
    ).toThrow("/api/auth");
    expect(() => parseAnswers(['openapi.title=<script>"x"'], modules)).toThrow(
      "openapi.title",
    );
    expect(() => parseAnswers(["openapi.enableEnv=lower"], modules)).toThrow(
      "openapi.enableEnv",
    );
  });

  test("openapi no longer requires the anbase module", () => {
    expect(openapiModule.requires).not.toContain("anbase");
  });
});
