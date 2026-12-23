import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ProtectedResourceGuard } from "@anbase/auth";
import { createCtx, createLogger, recordModule } from "@anbase/scaffold";
import { createSentLinkForwarder, createSentLinks } from "@anbase/sent-links";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveMcpOAuth } from "../src/modules/auth/mcp-oauth-plan";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import {
  isGuard,
  type Json,
  pluginsOf,
  signJwt,
  stringList,
  tablesFor,
} from "./auth-mcp-values";

// Renders the auth module with MCP OAuth behind the same-origin proxy, then
// runs its plugins in a real better-auth, reached the way a client reaches
// it: published paths on the web origin through the generated table and
// @anbase/sent-links' forwarder, and /api/auth for the web app's own calls.
const REPO = join(import.meta.dir, "../../..");
const CLI = join(REPO, "packages/cli");
const LIB = "apps/backend/src/lib";
export const WEB = "http://localhost:3000";
export const API = "http://localhost:8080";
const AUTH_BASE = "/api/auth";

export type { Json };

export interface McpRuntime {
  readonly dir: string;
  /** The memory adapter's tables, keyed by configured model name. */
  readonly tables: Record<string, Json[]>;
  /** A request to the web origin, answered through the published table. */
  web(path: string, init?: RequestInit): Promise<Response>;
  /** A request the web app makes to /api/auth, through its rewrite. */
  api(path: string, init?: RequestInit): Promise<Response>;
  signJwt(payload: Json): Promise<string>;
  guard: ProtectedResourceGuard;
  importLib(file: string): Promise<Json>;
  readRendered(path: string): string;
  cleanup(): void;
}

async function render(dir: string, answers: AuthAnswers): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy: true });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: true,
  });
  await authModule.apply(ctx, answers);
}

function packageDir(name: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, CLI));
}

function link(dir: string, name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

function stubProject(dir: string): void {
  const shared = join(dir, "node_modules/@demo/shared");
  mkdirSync(shared, { recursive: true });
  writeFileSync(
    join(shared, "package.json"),
    JSON.stringify({
      name: "@demo/shared",
      type: "module",
      exports: { "./sent-links": "./sent-links.ts" },
    }),
  );
  writeFileSync(
    join(shared, "sent-links.ts"),
    readFileSync(join(dir, "packages/shared/sent-links/index.ts"), "utf8"),
  );
  for (const name of [
    "better-auth",
    "@better-auth/mcp",
    "@better-auth/oauth-provider",
    "@better-auth/api-key",
    "@better-auth/cimd",
    "zod",
  ]) {
    link(dir, name, packageDir(name));
  }
  for (const name of ["auth", "env", "errors", "sent-links"]) {
    link(dir, `@anbase/${name}`, join(REPO, `packages/${name}`));
  }
  writeFileSync(
    join(dir, LIB, "auth.ts"),
    "export let auth: unknown;\nexport function bind(value: unknown) {\n  auth = value;\n}\n",
  );
}

export interface RuntimeOptions {
  /** Leaves out the disabledPaths auth.ts would set, to test what stands behind them. */
  readonly withoutDisabledPaths?: boolean;
}

export async function createMcpRuntime(
  answers: AuthAnswers,
  options: RuntimeOptions = {},
): Promise<McpRuntime> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-auth-mcp-"));
  await render(dir, { mcpOAuth: true, ...answers });
  stubProject(dir);
  const importLib = (file: string): Promise<Json> =>
    import(join(dir, LIB, file));
  const keys = answers.apiKeys
    ? pluginsOf((await importLib("auth-api-keys.ts")).apiKeyPlugins)
    : [];
  const plugins = [
    ...pluginsOf((await importLib("auth-mcp.ts")).mcpOAuthPlugins),
    ...keys,
  ];
  const clients = await importLib("auth-mcp-clients.ts");
  const disabledPaths = options.withoutDisabledPaths
    ? []
    : stringList(clients.MCP_OAUTH_DISABLED_PATHS);
  const tables = tablesFor(plugins);
  const auth = betterAuth({
    database: memoryAdapter(tables),
    secret: "a-test-secret-that-is-long-enough-000",
    baseURL: API,
    trustedOrigins: [WEB],
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: true, storage: "memory" },
    disabledPaths,
    plugins,
  });
  const stub = await importLib("auth.ts");
  if (typeof stub.bind !== "function") throw new Error("auth stub has no bind");
  stub.bind(auth);
  const table = await import(
    join(dir, "node_modules/@demo/shared/sent-links.ts")
  );
  // The generated forwarder passes the same plan as its cors option.
  const cors = resolveMcpOAuth({ mcpOAuth: true, ...answers })?.cors;
  const forward = createSentLinkForwarder(createSentLinks(table.SENT_LINKS), {
    proxy: { kind: "fetch", forward: (request) => auth.handler(request) },
    apiOrigin: API,
    cors: cors ?? undefined,
  });
  const { mcpGuard } = await importLib("mcp-guard.ts");
  if (!isGuard(mcpGuard)) throw new Error("mcp-guard.ts exports no guard");
  return {
    dir,
    tables,
    web: (path, init) => forward(new Request(`${WEB}${path}`, init)),
    api: (path, init) =>
      auth.handler(new Request(`${API}${AUTH_BASE}${path}`, init)),
    signJwt: (payload) => signJwt(auth.api, payload),
    guard: mcpGuard,
    importLib,
    readRendered: (path) => readFileSync(join(dir, path), "utf8"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
