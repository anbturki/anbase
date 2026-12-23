import { describe, expect, test } from "bun:test";
import { ForbiddenError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { Elysia, t } from "elysia";
import { errorPlugin } from "../src/error-plugin";
import { requestIdPlugin } from "../src/request-id-plugin";
import {
  namedSessionGuard,
  SessionGuardConfigError,
  sessionGuard,
} from "../src/session-guard";
import {
  SESSION_GUARD_ERROR_CODE,
  type SessionGuardErrorPort,
} from "../src/session-guard-errors";

interface TestPrincipal {
  readonly userId: string;
  readonly activeScope?: string;
  readonly grants?: readonly string[];
}

const PRINCIPALS: Record<string, TestPrincipal> = {
  alice: { userId: "alice", activeScope: "acct_1", grants: ["doc:read"] },
  bob: { userId: "bob" },
  blank: { userId: "blank", activeScope: "" },
};

const USER_HEADER = "x-test-user";

function resolveFromHeader(request: Request): TestPrincipal | null {
  const user = request.headers.get(USER_HEADER);
  if (user === null) return null;
  return PRINCIPALS[user] ?? null;
}

function scopeOf(principal: TestPrincipal): string | undefined {
  return principal.activeScope;
}

function authorize({
  principal,
  permission,
}: {
  principal: TestPrincipal;
  permission: string;
}): boolean {
  return principal.grants?.includes(permission) ?? false;
}

function silentLogger() {
  return createLogger({ name: "test", level: "silent" });
}

function request(path: string, user?: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (user !== undefined) headers.set(USER_HEADER, user);
  return new Request(`http://localhost${path}`, { ...init, headers });
}

async function codeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { code: string };
  return body.code;
}

function guardedApp() {
  return new Elysia()
    .use(requestIdPlugin)
    .use(errorPlugin(silentLogger()))
    .use(sessionGuard(resolveFromHeader, { scopeOf, authorize }))
    .get("/me", ({ principal }) => principal.userId, { session: true })
    .get("/scoped", ({ scopeId }) => scopeId ?? "none", {
      session: { scope: true },
    })
    .get("/docs", ({ principal }) => principal.userId, {
      session: { permissions: ["doc:read"] },
    })
    .get("/docs/edit", () => "edited", {
      session: { permissions: ["doc:read", "doc:update"] },
    })
    .get("/open", () => "open");
}

describe("sessionGuard", () => {
  test("hands the resolved principal and scope to the handler", async () => {
    const app = guardedApp();

    const me = await app.handle(request("/me", "alice"));
    const scoped = await app.handle(request("/scoped", "alice"));

    expect(me.status).toBe(200);
    expect(await me.text()).toBe("alice");
    expect(await scoped.text()).toBe("acct_1");
  });

  test("refuses a request with no principal with 401 unauthenticated", async () => {
    const app = guardedApp();

    const anonymous = await app.handle(request("/me"));
    const unknown = await app.handle(request("/me", "mallory"));

    expect(anonymous.status).toBe(401);
    expect(await codeOf(anonymous)).toBe(
      SESSION_GUARD_ERROR_CODE.unauthenticated,
    );
    expect(unknown.status).toBe(401);
  });

  test("leaves routes without the option alone", async () => {
    const response = await guardedApp().handle(request("/open"));

    expect(response.status).toBe(200);
  });

  test("refuses a route that needs a scope when the principal has none, or a blank one", async () => {
    const app = guardedApp();

    const none = await app.handle(request("/scoped", "bob"));
    const blank = await app.handle(request("/scoped", "blank"));

    expect(none.status).toBe(403);
    expect(await codeOf(none)).toBe(SESSION_GUARD_ERROR_CODE.scopeRequired);
    expect(blank.status).toBe(403);
  });

  test("checks every permission and names the one refused", async () => {
    const app = guardedApp();

    const read = await app.handle(request("/docs", "alice"));
    const edit = await app.handle(request("/docs/edit", "alice"));

    expect(read.status).toBe(200);
    expect(edit.status).toBe(403);
    const body = (await edit.json()) as {
      code: string;
      detail: { permission: string };
    };
    expect(body.code).toBe(SESSION_GUARD_ERROR_CODE.permissionDenied);
    expect(body.detail.permission).toBe("doc:update");
  });

  test("never runs the handler for a refused request", async () => {
    let ran = false;
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(sessionGuard(resolveFromHeader))
      .post(
        "/write",
        () => {
          ran = true;
          return "written";
        },
        { session: true },
      );

    const response = await app.handle(
      request("/write", undefined, { method: "POST" }),
    );

    expect(response.status).toBe(401);
    expect(ran).toBe(false);
  });

  test("awaits an asynchronous resolver and authorize", async () => {
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(
        sessionGuard(
          async (incoming: Request) => {
            await Bun.sleep(1);
            return resolveFromHeader(incoming);
          },
          {
            authorize: async (check) => {
              await Bun.sleep(1);
              return authorize(check);
            },
          },
        ),
      )
      .get("/docs", () => "ok", { session: { permissions: ["doc:read"] } });

    const allowed = await app.handle(request("/docs", "alice"));
    const refused = await app.handle(request("/docs", "bob"));

    expect(allowed.status).toBe(200);
    expect(refused.status).toBe(403);
  });

  test("fails closed when the resolver throws", async () => {
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(
        sessionGuard(() => {
          throw new Error("session store unreachable");
        }),
      )
      .get("/me", () => "ok", { session: true });

    const response = await app.handle(request("/me", "alice"));

    expect(response.status).toBe(500);
  });

  test("answers through an injected error port", async () => {
    class Unauthorized extends ForbiddenError {}
    const errors: SessionGuardErrorPort = {
      unauthenticated: () => new Unauthorized("nope", undefined, "custom_code"),
      scopeRequired: () => new ForbiddenError(),
      forbidden: () => new ForbiddenError(),
    };
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(sessionGuard(resolveFromHeader, { errors }))
      .get("/me", () => "ok", { session: true });

    const response = await app.handle(request("/me"));

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("custom_code");
  });

  test("refuses at registration a route asking for a check the guard cannot make", () => {
    const withoutScope = () =>
      new Elysia()
        .use(sessionGuard(resolveFromHeader))
        .get("/scoped", () => "ok", { session: { scope: true } });
    const withoutAuthorize = () =>
      new Elysia()
        .use(sessionGuard(resolveFromHeader))
        .get("/docs", () => "ok", { session: { permissions: ["doc:read"] } });
    const emptyPermission = () =>
      new Elysia()
        .use(sessionGuard(resolveFromHeader, { authorize }))
        .get("/docs", () => "ok", { session: { permissions: [" "] } });

    expect(withoutScope).toThrow(SessionGuardConfigError);
    expect(withoutAuthorize).toThrow(SessionGuardConfigError);
    expect(emptyPermission).toThrow(SessionGuardConfigError);
  });

  test("a named guard reads its own route option, beside the default one", async () => {
    const apiKeys: Record<string, TestPrincipal> = { key_1: { userId: "svc" } };
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(sessionGuard(resolveFromHeader))
      .use(
        namedSessionGuard("apiKey", (incoming: Request) => {
          const key = incoming.headers.get("x-api-key");
          return key === null ? null : apiKeys[key];
        }),
      )
      .get("/me", ({ principal }) => principal.userId, { session: true })
      .get("/service", ({ principal }) => principal.userId, { apiKey: true });

    const user = await app.handle(request("/me", "alice"));
    const service = await app.handle(
      new Request("http://localhost/service", {
        headers: { "x-api-key": "key_1" },
      }),
    );
    const sessionOnService = await app.handle(request("/service", "alice"));

    expect(await user.text()).toBe("alice");
    expect(await service.text()).toBe("svc");
    expect(sessionOnService.status).toBe(401);
  });

  test("two guards on one route write their own context keys", async () => {
    interface ApiKey {
      readonly keyId: string;
      readonly account: string;
    }
    const apiKeys: Record<string, ApiKey> = {
      key_1: { keyId: "key_1", account: "acct_9" },
    };
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(sessionGuard(resolveFromHeader, { scopeOf }))
      .use(
        namedSessionGuard(
          "apiKey",
          (incoming: Request) => {
            const key = incoming.headers.get("x-api-key");
            return key === null ? null : apiKeys[key];
          },
          {
            scopeOf: (key) => key.account,
            contextKeys: { principal: "apiKey", scopeId: "apiKeyScope" },
          },
        ),
      )
      .get(
        "/both",
        ({ principal, scopeId, apiKey, apiKeyScope }) =>
          `${principal.userId}:${scopeId}:${apiKey.keyId}:${apiKeyScope}`,
        { session: true, apiKey: true },
      );

    const response = await app.handle(
      request("/both", "alice", { headers: { "x-api-key": "key_1" } }),
    );

    expect(await response.text()).toBe("alice:acct_1:key_1:acct_9");
  });

  test("refuses context keys that are blank or the same", () => {
    const sameKeys = () =>
      sessionGuard(resolveFromHeader, {
        contextKeys: { principal: "who", scopeId: "who" },
      });
    const blankKey = () =>
      sessionGuard(resolveFromHeader, { contextKeys: { principal: "" } });

    expect(sameKeys).toThrow(SessionGuardConfigError);
    expect(blankKey).toThrow(SessionGuardConfigError);
  });

  test("takes only an object principal, so false cannot pass as one", () => {
    const resolveFlag = (_request: Request): false | null => null;
    // @ts-expect-error a principal is an object; false is not "no principal"
    const guard = () => sessionGuard(resolveFlag);

    expect(guard).toBeDefined();
  });

  test("types the route option and the handler context", () => {
    const app = new Elysia()
      .use(sessionGuard(resolveFromHeader, { scopeOf }))
      .get("/me", ({ principal, scopeId }) => `${principal.userId}${scopeId}`, {
        session: { scope: true },
      });
    const invalid = () =>
      new Elysia().use(sessionGuard(resolveFromHeader)).get("/x", () => "x", {
        // @ts-expect-error scope takes a boolean
        session: { scope: "yes" },
      });

    expect(app).toBeDefined();
    expect(invalid).toBeDefined();
  });

  test("validation runs before the guard, so a malformed body is refused before the session is read", async () => {
    let resolved = false;
    const app = new Elysia()
      .use(errorPlugin(silentLogger()))
      .use(
        sessionGuard((incoming: Request) => {
          resolved = true;
          return resolveFromHeader(incoming);
        }),
      )
      .post("/notes", ({ body }) => body.title, {
        session: true,
        body: t.Object({ title: t.String() }),
      });

    const response = await app.handle(
      request("/notes", undefined, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: 1 }),
      }),
    );

    expect(response.status).toBe(422);
    expect(resolved).toBe(false);
  });
});
