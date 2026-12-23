import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderAuth } from "./auth-mcp-render";

const ROUTE = "apps/backend/src/routes/auth.ts";
// The CLI does not depend on elysia; the generated backend gets it from its own install.
const ELYSIA = Bun.resolveSync("elysia", join(import.meta.dir, "../../elysia"));
const TRUSTED = "http://web.test";
const STRANGER = "http://elsewhere.test";

type Handle = (request: Request) => Promise<Response>;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-cors-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function isServer(value: unknown): value is { handle: Handle } {
  return (
    typeof value === "object" &&
    value !== null &&
    "handle" in value &&
    typeof value.handle === "function"
  );
}

const SERVER = `import { Elysia } from ${JSON.stringify(ELYSIA)};
import { authRoutes } from "./route";

const server = new Elysia()
  .use(authRoutes)
  .options("/v1/uploads/x", () => new Response(null, { status: 299 }));

export const handle = (request: Request) => server.handle(request);
`;

// The generated route, with its config and better-auth swapped for stubs, in
// an app that also has a route answering its own preflights.
async function app(
  origins: readonly string[],
  isProduction = false,
): Promise<Handle> {
  const ctx = await renderAuth(dir, {});
  const run = join(dir, "run");
  mkdirSync(run, { recursive: true });
  writeFileSync(
    join(run, "config.ts"),
    `export const config = { cors: { origins: ${JSON.stringify(origins)} }, env: { isProduction: ${isProduction} } };\n`,
  );
  writeFileSync(
    join(run, "auth.ts"),
    `export const auth = {
  handler: async () => {
    const headers = new Headers({ vary: "Accept" });
    headers.append("set-cookie", "a=1; Path=/");
    headers.append("set-cookie", "b=2; Path=/");
    return new Response("ok", { headers });
  },
};
`,
  );
  const source = (await ctx.read(ROUTE))
    .replace('"@demo/shared/config"', JSON.stringify(join(run, "config.ts")))
    .replace('"../lib/auth"', JSON.stringify(join(run, "auth.ts")))
    .replace('"elysia"', JSON.stringify(ELYSIA));
  writeFileSync(join(run, "route.ts"), source);
  writeFileSync(join(run, "server.ts"), SERVER);
  const loaded: unknown = await import(join(run, "server.ts"));
  if (!isServer(loaded)) throw new Error("no server");
  return loaded.handle;
}

function preflight(path: string, origin: string): Request {
  return new Request(`http://api.test${path}`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
}

describe("the generated auth route answers CORS for its own mount only", () => {
  test("another route's preflight reaches that route", async () => {
    const handle = await app([TRUSTED]);
    const response = await handle(preflight("/v1/uploads/x", STRANGER));
    expect({
      status: response.status,
      origin: response.headers.get("access-control-allow-origin"),
    }).toEqual({ status: 299, origin: null });
  });

  test("a trusted origin's preflight to the auth mount is allowed with credentials", async () => {
    const handle = await app([TRUSTED]);
    const response = await handle(
      preflight("/api/auth/sign-in/email", TRUSTED),
    );
    expect({
      status: response.status,
      origin: response.headers.get("access-control-allow-origin"),
      credentials: response.headers.get("access-control-allow-credentials"),
      methods: response.headers.get("access-control-allow-methods"),
      headers: response.headers.get("access-control-allow-headers"),
    }).toEqual({
      status: 204,
      origin: TRUSTED,
      credentials: "true",
      methods: "POST",
      headers: "content-type",
    });
  });

  test("an untrusted origin gets no allow-origin, on a preflight or a request", async () => {
    const handle = await app([TRUSTED]);
    const pre = await handle(preflight("/api/auth/sign-in/email", STRANGER));
    const real = await handle(
      new Request("http://api.test/api/auth/get-session", {
        headers: { origin: STRANGER },
      }),
    );
    expect({
      preflight: pre.headers.get("access-control-allow-origin"),
      methods: pre.headers.get("access-control-allow-methods"),
      request: real.headers.get("access-control-allow-origin"),
    }).toEqual({ preflight: null, methods: null, request: null });
  });

  test("a trusted request keeps better-auth's status, body and every Set-Cookie", async () => {
    const handle = await app([TRUSTED]);
    const response = await handle(
      new Request("http://api.test/api/auth/get-session", {
        headers: { origin: TRUSTED },
      }),
    );
    expect({
      status: response.status,
      body: await response.text(),
      origin: response.headers.get("access-control-allow-origin"),
      cookies: response.headers.getSetCookie(),
      vary: response.headers.get("vary"),
    }).toEqual({
      status: 200,
      body: "ok",
      origin: TRUSTED,
      cookies: ["a=1; Path=/", "b=2; Path=/"],
      vary: "Accept, Origin",
    });
  });

  for (const isProduction of [false, true]) {
    test(`an empty TRUSTED_ORIGINS reflects only loopback origins (production: ${isProduction})`, async () => {
      const handle = await app([], isProduction);
      const allowed: Record<string, string | null> = {};
      for (const origin of [
        "http://localhost:3000",
        "https://127.0.0.1:8443",
        "http://[::1]:5173",
        STRANGER,
        "https://app.localhost.example.com",
        "null",
      ]) {
        const response = await handle(preflight("/api/auth/x", origin));
        allowed[origin] = response.headers.get("access-control-allow-origin");
      }
      expect(allowed).toEqual({
        "http://localhost:3000": "http://localhost:3000",
        "https://127.0.0.1:8443": "https://127.0.0.1:8443",
        "http://[::1]:5173": "http://[::1]:5173",
        [STRANGER]: null,
        "https://app.localhost.example.com": null,
        null: null,
      });
    });
  }

  test("a preflight varies on what it asked for", async () => {
    const handle = await app([TRUSTED]);
    const response = await handle(preflight("/api/auth/x", TRUSTED));
    expect(response.headers.get("vary")).toBe(
      "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    );
  });

  test("a TRUSTED_ORIGINS list does not also admit loopback origins", async () => {
    const handle = await app([TRUSTED]);
    const response = await handle(
      preflight("/api/auth/x", "http://localhost:3000"),
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});
