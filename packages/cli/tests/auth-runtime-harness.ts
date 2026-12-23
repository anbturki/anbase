import { expect } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type ApiKeyFormat, createApiKeyFormat } from "@anbase/auth";
import {
  type Ctx,
  createCtx,
  createLogger,
  recordModule,
} from "@anbase/scaffold";
import {
  type BetterAuthOptions,
  type BetterAuthPlugin,
  betterAuth,
} from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { MODEL_FEATURE } from "../src/modules/auth/schema-features";
import { modelNameOf } from "../src/modules/auth/schema-lookup";
import { AUTH_MODELS, isAuthModel } from "../src/modules/auth/schema-models";
import {
  resolveSchemaNames,
  type SchemaNames,
} from "../src/modules/auth/schema-names";
import { coreModelConfig } from "../src/modules/auth/schema-names-source";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";

// Runs the plugins the auth module renders against a real better-auth on its
// in-memory adapter, through better-auth's own HTTP handler.
const REPO = join(import.meta.dir, "../../..");
const CLI = join(REPO, "packages/cli");
export const LIB = "apps/backend/src/lib";
/** The rendered auth.ts, kept under this name once a stub replaces it. */
export const RENDERED_AUTH_FILE = "auth.rendered.txt";
export const ORIGIN = "http://localhost:3001";
const AUTH_PATH = "/api/auth";
// Plugin tables anbase does not rename, by the file whose plugin needs them.
const PLUGIN_TABLES = { "auth-passkey.ts": "passkey" } as const;

export type Table = Record<string, unknown>[];

export interface Caller {
  readonly userId: string;
  readonly cookie: string;
}

export interface Reply {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

/** What a test calls on better-auth's context, outside any endpoint. */
export interface OutsideEndpoint {
  /** better-auth's adapter, handed to a hook as its endpoint context would. */
  readonly adapter: unknown;
  readonly internalAdapter: {
    createUser(
      user: { email: string; name: string; emailVerified: boolean },
      source: { method: string },
    ): Promise<unknown>;
  };
}

export interface Runtime {
  readonly dir: string;
  readonly tables: Record<string, Table>;
  readonly format: Pick<ApiKeyFormat, "isWellFormed"> | null;
  post(
    path: string,
    body: object,
    caller?: Caller,
    extraHeaders?: Record<string, string>,
  ): Promise<Reply>;
  signUp(email: string): Promise<Caller>;
  /** Better-auth's own HTTP handler, for requests `post` does not cover. */
  handle(request: Request): Promise<Response>;
  /** better-auth's context, for calls made outside any endpoint. */
  context(): Promise<OutsideEndpoint>;
  rows(model: string): Table;
  /** Imports a rendered backend lib file; its `./auth` is this better-auth. */
  importLib(file: string): Promise<Record<string, unknown>>;
  cleanup(): void;
}

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

async function render(
  dir: string,
  answers: AuthAnswers,
  afterAuth: AfterAuth,
): Promise<void> {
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
  await clientModule.apply(ctx, { sameOriginApiProxy: false });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: false,
  });
  await authModule.apply(ctx, answers);
  recordModule(ctx.manifest, "auth", authModule.version, answers);
  await afterAuth(ctx);
}

// Records every line on globalThis: Bun resolves a bare specifier once per
// process, so every render in one test file shares the first stub it loaded.
const LOGGED_KEY = "__anbaseTestLogged";

// Request ids come from the real package; only createLogger is replaced.
const LOGGER_STUB = `export { REQUEST_ID_HEADER, resolveRequestId } from "${join(REPO, "packages/logger/dist/index.js")}";
function record(level: string) {
  return (fields: unknown, message: string) => {
    const store = Reflect.get(globalThis, "${LOGGED_KEY}");
    if (Array.isArray(store)) store.push({ level, fields, message });
  };
}
export function createLogger() {
  return { error: record("error"), warn: record("warn"), info: record("info"), debug: record("debug") };
}
`;

/** What rendered code logged through @anbase/logger since the last call. */
export function loggedLines(): { level: string; message: string }[] {
  const store: unknown = Reflect.get(globalThis, LOGGED_KEY);
  Reflect.set(globalThis, LOGGED_KEY, []);
  if (!Array.isArray(store)) return [];
  return store.map((line) => ({
    level: String(line.level),
    message: String(line.message),
  }));
}

Reflect.set(globalThis, LOGGED_KEY, []);

// The rendered files import the shared package's sent-links table and config
// and the backend's auth-email: the real table, a config and a mail capture.
function stubProject(dir: string): void {
  const link = (name: string, target: string) => {
    const path = join(dir, "node_modules", name);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  };
  const shared = join(dir, "node_modules/@demo/shared");
  mkdirSync(shared, { recursive: true });
  const exports: Record<string, string> = { "./config": "./config.ts" };
  const sentLinks = join(dir, "packages/shared/sent-links/index.ts");
  if (existsSync(sentLinks)) {
    exports["./sent-links"] = "./sent-links.ts";
    writeFileSync(
      join(shared, "sent-links.ts"),
      readFileSync(sentLinks, "utf8"),
    );
  }
  writeFileSync(
    join(shared, "package.json"),
    JSON.stringify({ name: "@demo/shared", type: "module", exports }),
  );
  writeFileSync(
    join(shared, "config.ts"),
    `export const config = { cors: { origins: ["${ORIGIN}"] }, env: { isProduction: false }, log: { level: "info" } };\n`,
  );
  // A logger that records each line, so a test can see what was logged.
  const logger = join(dir, "node_modules/@anbase/logger");
  mkdirSync(logger, { recursive: true });
  writeFileSync(
    join(logger, "package.json"),
    JSON.stringify({
      name: "@anbase/logger",
      type: "module",
      exports: "./index.ts",
    }),
  );
  writeFileSync(join(logger, "index.ts"), LOGGER_STUB);
  writeFileSync(
    join(dir, LIB, "auth-email.ts"),
    `export const sent: { to: string; html: string; text?: string; subject?: string; kind?: string }[] = [];
export const AUTH_EMAIL_KIND = { signIn: "sign-in", invitation: "invitation" } as const;
export async function sendAuthEmail(to: string, _subject: string, html: string) {
  sent.push({ to, html });
}
export async function deliverAuthEmail(
  kind: string,
  to: string,
  message: { subject: string; html: string; text: string },
) {
  sent.push({ kind, to, ...message });
}
`,
  );
  link("better-auth", packageDir("better-auth", CLI));
  link("@better-auth/api-key", packageDir("@better-auth/api-key", CLI));
  link("@better-auth/passkey", packageDir("@better-auth/passkey", CLI));
  link("@anbase/auth", join(REPO, "packages/auth"));
  link("@anbase/errors", join(REPO, "packages/errors"));
  link("@anbase/env", join(REPO, "packages/env"));
  link("@anbase/sent-links", join(REPO, "packages/sent-links"));
  link("@anbase/email", join(REPO, "packages/email"));
  link("zod", packageDir("zod", join(REPO, "packages/env")));
}

function pluginList(value: unknown, name: string): BetterAuthPlugin[] {
  if (!Array.isArray(value)) throw new Error(`${name} is not an array`);
  return value.filter(
    (plugin): plugin is BetterAuthPlugin =>
      typeof plugin === "object" && plugin !== null && "id" in plugin,
  );
}

async function renderedExport(
  dir: string,
  file: string,
  name: string,
): Promise<BetterAuthPlugin[]> {
  const path = join(dir, LIB, file);
  if (!existsSync(path)) return [];
  const loaded: Record<string, unknown> = await import(path);
  return pluginList(loaded[name], name);
}

function keyFormat(dir: string): Pick<ApiKeyFormat, "isWellFormed"> | null {
  const path = join(dir, LIB, "auth-api-keys.ts");
  if (!existsSync(path)) return null;
  const prefix = /createApiKeyFormat\(\{ prefix: "([^"]+)" \}\)/.exec(
    readFileSync(path, "utf8"),
  )?.[1];
  if (prefix === undefined)
    throw new Error("no key prefix in auth-api-keys.ts");
  return createApiKeyFormat({ prefix });
}

function pluginTables(dir: string): string[] {
  return Object.entries(PLUGIN_TABLES)
    .filter(([file]) => existsSync(join(dir, LIB, file)))
    .map(([, table]) => table);
}

// The MCP OAuth plugins are not loaded here (auth-mcp-harness runs them).
const HARNESS_MODELS = AUTH_MODELS.filter(
  (model) => MODEL_FEATURE[model] !== "mcpOAuth",
);

/** The memory adapter keys its tables by the configured model name. */
function tableKey(names: SchemaNames, model: string): string {
  return isAuthModel(model) ? modelNameOf(names, model) : model;
}

function parsedBody(text: string): unknown {
  try {
    return text === "" ? {} : JSON.parse(text);
  } catch {
    return { text };
  }
}

function parseReply(status: number, text: string): Reply {
  const parsed = parsedBody(text);
  const body: Record<string, unknown> =
    typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
  return { status, body };
}

function userIdOf(body: Record<string, unknown>): string {
  const user = body.user;
  return typeof user === "object" && user !== null && "id" in user
    ? String(user.id)
    : "";
}

// The rendered auth.ts needs the project's database; files importing it get
// this instance instead, through a live binding set once it exists. The stub
// is written before any rendered file loads, since some import it.
function stubRenderedAuth(dir: string): void {
  writeFileSync(
    join(dir, LIB, RENDERED_AUTH_FILE),
    readFileSync(join(dir, LIB, "auth.ts"), "utf8"),
  );
  writeFileSync(
    join(dir, LIB, "auth.ts"),
    "export let auth: unknown;\nexport function bind(value: unknown) {\n  auth = value;\n}\n",
  );
}

async function bindRenderedAuth(dir: string, auth: unknown): Promise<void> {
  const stub: Record<string, unknown> = await import(join(dir, LIB, "auth.ts"));
  const bind = stub.bind;
  if (typeof bind !== "function") throw new Error("auth stub has no bind");
  bind(auth);
}

/** Renders the auth module with `answers` and loads its plugins into better-auth. */
/** Applies sibling modules to the render after auth, as anbase add would. */
export type AfterAuth = (ctx: Ctx) => Promise<void>;

export type ExtraOptions = (
  importLib: (file: string) => Promise<Record<string, unknown>>,
  dir: string,
) => Promise<Partial<BetterAuthOptions>>;

export async function createRuntime(
  answers: AuthAnswers,
  extra: ExtraOptions = async () => ({}),
  afterAuth: AfterAuth = async () => undefined,
): Promise<Runtime> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-auth-runtime-"));
  await render(dir, answers, afterAuth);
  stubProject(dir);
  stubRenderedAuth(dir);
  const options = await extra((file) => import(join(dir, LIB, file)), dir);
  const plugins = [
    ...(await renderedExport(
      dir,
      "auth-organization.ts",
      "organizationPlugins",
    )),
    ...(await renderedExport(dir, "auth-api-keys.ts", "apiKeyPlugins")),
    ...(await renderedExport(dir, "auth-passkey.ts", "passkeyPlugins")),
  ];
  const names = resolveSchemaNames(answers);
  const tables: Record<string, Table> = Object.fromEntries(
    [...HARNESS_MODELS, ...pluginTables(dir)].map((model) => [
      tableKey(names, model),
      [],
    ]),
  );
  const auth = betterAuth({
    database: memoryAdapter(tables),
    secret: "a-test-secret-that-is-long-enough-000",
    baseURL: ORIGIN,
    emailAndPassword: { enabled: true },
    ...coreModelConfig(names),
    ...options,
    plugins: [...plugins, ...(options.plugins ?? [])],
  });

  async function post(
    path: string,
    body: object,
    caller?: Caller,
    extraHeaders: Record<string, string> = {},
  ): Promise<Reply> {
    const headers = new Headers({
      ...extraHeaders,
      "content-type": "application/json",
      origin: ORIGIN,
    });
    if (caller) headers.set("cookie", caller.cookie);
    const response = await auth.handler(
      new Request(`${ORIGIN}${AUTH_PATH}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );
    return parseReply(response.status, await response.text());
  }

  async function signUp(email: string): Promise<Caller> {
    const headers = new Headers({
      "content-type": "application/json",
      origin: ORIGIN,
    });
    const response = await auth.handler(
      new Request(`${ORIGIN}${AUTH_PATH}/sign-up/email`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          email,
          password: "password1234",
          name: email.split("@")[0] ?? "",
        }),
      }),
    );
    const cookie =
      (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const reply = parseReply(response.status, await response.text());
    return { userId: userIdOf(reply.body), cookie };
  }

  await bindRenderedAuth(dir, auth);

  return {
    dir,
    tables,
    format: keyFormat(dir),
    post,
    signUp,
    handle: (request) => auth.handler(request),
    context: () => auth.$context,
    rows: (model) => tables[tableKey(names, model)] ?? [],
    importLib: (file) => import(join(dir, LIB, file)),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export function expectRefused(reply: Reply, message: string): void {
  expect({ status: reply.status >= 400, message: reply.body.message }).toEqual({
    status: true,
    message,
  });
}

export function expectOk(reply: Reply): void {
  expect({ status: reply.status, message: reply.body.message }).toEqual({
    status: 200,
    message: undefined,
  });
}
