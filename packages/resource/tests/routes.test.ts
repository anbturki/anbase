import { describe, expect, test } from "bun:test";
import { errorPlugin, namedSessionGuard, sessionGuard } from "@anbase/elysia";
import { createLogger } from "@anbase/logger";
import { Elysia, t } from "elysia";
import { z } from "zod";
import { ROUTE_GUARD } from "../src/constants";
import { createResourceRoutes } from "../src/elysia";
import { ResourceConfigError } from "../src/errors";
import { createResourceService } from "../src/service";
import { memoryNotes } from "./support/memory-repository";

interface Principal {
  readonly id: string;
  readonly scopeId: string | null;
}

const ORIGIN = "http://localhost";
const PRINCIPAL_HEADER = "x-test-principal";
const SCOPE_HEADER = "x-test-scope";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

const schemas = {
  create: z.object({
    title: z.string().min(1),
    body: z.string().nullable().optional(),
  }),
  update: z.object({
    title: z.string().min(1).optional(),
    body: z.string().nullable().optional(),
  }),
};

// Reads the principal from test headers, as a real resolver reads a session cookie.
function principalOf(request: Request): Principal | null {
  const id = request.headers.get(PRINCIPAL_HEADER);
  if (id === null) return null;
  return { id, scopeId: request.headers.get(SCOPE_HEADER) };
}

const session = sessionGuard(principalOf, {
  scopeOf: (principal) => principal.scopeId,
});
const logger = createLogger({ name: "test", level: "silent" });

function appFor(routes: ReturnType<typeof createResourceRoutes>) {
  return new Elysia().use(errorPlugin(logger)).use(routes);
}

function scopedApp() {
  const service = createResourceService(memoryNotes(), { name: "note" });
  return appFor(
    createResourceRoutes({
      prefix: "/notes",
      service,
      schemas,
      scoped: true,
      session,
    }),
  );
}

interface Call {
  readonly method?: string;
  readonly path: string;
  readonly body?: unknown;
  readonly principal?: string;
  readonly scope?: string;
}

async function call(app: ReturnType<typeof appFor>, request: Call) {
  const headers = new Headers({ "content-type": "application/json" });
  if (request.principal !== undefined)
    headers.set(PRINCIPAL_HEADER, request.principal);
  if (request.scope !== undefined) headers.set(SCOPE_HEADER, request.scope);
  const response = await app.handle(
    new Request(`${ORIGIN}${request.path}`, {
      method: request.method ?? "GET",
      headers,
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
    }),
  );
  const isJson =
    response.headers.get("content-type")?.includes("json") === true;
  const body = isJson ? await response.json() : null;
  return { status: response.status, body };
}

const SIGNED_IN = { principal: "user_1", scope: "acct_1" } as const;

describe("createResourceRoutes, scoped and session-guarded", () => {
  test("create, read, list, update and delete within the session's scope", async () => {
    const app = scopedApp();
    const created = await call(app, {
      ...SIGNED_IN,
      method: "POST",
      path: "/notes",
      body: { title: "a" },
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      title: "a",
      scopeId: "acct_1",
      body: null,
    });
    const id: string = created.body.id;

    expect(
      (await call(app, { ...SIGNED_IN, path: `/notes/${id}` })).body.title,
    ).toBe("a");
    const listed = await call(app, { ...SIGNED_IN, path: "/notes?limit=10" });
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual({
      object: "list",
      data: [created.body],
      hasMore: false,
      nextCursor: null,
    });
    const updated = await call(app, {
      ...SIGNED_IN,
      method: "PATCH",
      path: `/notes/${id}`,
      body: { title: "b" },
    });
    expect(updated.body.title).toBe("b");
    const deleted = await call(app, {
      ...SIGNED_IN,
      method: "DELETE",
      path: `/notes/${id}`,
    });
    expect(deleted).toEqual({ status: 204, body: null });
    expect(
      (await call(app, { ...SIGNED_IN, path: `/notes/${id}` })).status,
    ).toBe(404);
  });

  test("no session is 401 and no scope is 403, before the service runs", async () => {
    const app = scopedApp();
    const anonymous = await call(app, {
      method: "POST",
      path: "/notes",
      body: { title: "a" },
    });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe("unauthenticated");
    const unscoped = await call(app, { principal: "user_1", path: "/notes" });
    expect(unscoped.status).toBe(403);
    expect(unscoped.body.code).toBe("scope_required");
  });

  test("another scope's row is a 404 with the resource's code", async () => {
    const app = scopedApp();
    const created = await call(app, {
      ...SIGNED_IN,
      method: "POST",
      path: "/notes",
      body: { title: "a" },
    });
    const other = await call(app, {
      principal: "user_2",
      scope: "acct_2",
      path: `/notes/${created.body.id}`,
    });
    expect(other.status).toBe(404);
    expect(other.body.code).toBe("note_not_found");
    expect(
      (
        await call(app, {
          principal: "user_2",
          scope: "acct_2",
          path: "/notes",
        })
      ).body.data,
    ).toEqual([]);
  });

  test("a bad body or a non-uuid id is 422; a missing uuid is 404", async () => {
    const app = scopedApp();
    const empty = await call(app, {
      ...SIGNED_IN,
      method: "POST",
      path: "/notes",
      body: { title: "" },
    });
    expect(empty.status).toBe(422);
    expect(
      (await call(app, { ...SIGNED_IN, path: "/notes/not-a-uuid" })).status,
    ).toBe(422);
    expect(
      (await call(app, { ...SIGNED_IN, path: `/notes/${MISSING_ID}` })).status,
    ).toBe(404);
    expect(
      (await call(app, { ...SIGNED_IN, path: "/notes?limit=many" })).status,
    ).toBe(422);
    expect(
      (await call(app, { ...SIGNED_IN, path: "/notes?limit=0" })).status,
    ).toBe(200);
  });

  test("only the listed operations are served", async () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    const app = appFor(
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: true,
        session,
        operations: ["list", "get"],
      }),
    );
    expect(
      (
        await call(app, {
          ...SIGNED_IN,
          method: "POST",
          path: "/notes",
          body: { title: "a" },
        })
      ).status,
    ).toBe(404);
    expect((await call(app, { ...SIGNED_IN, path: "/notes" })).status).toBe(
      200,
    );
  });
});

describe("createResourceRoutes guards", () => {
  test("public operations of an unscoped resource need no session; the rest still do", async () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    const app = appFor(
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: false,
        session,
        guards: { list: ROUTE_GUARD.public, get: ROUTE_GUARD.public },
      }),
    );
    expect((await call(app, { path: "/notes" })).status).toBe(200);
    expect(
      (
        await call(app, {
          method: "POST",
          path: "/notes",
          body: { title: "a" },
        })
      ).status,
    ).toBe(401);
    const created = await call(app, {
      principal: "user_1",
      method: "POST",
      path: "/notes",
      body: { title: "a" },
    });
    expect(created.status).toBe(201);
    expect(created.body.scopeId).toBeNull();
  });

  test("a named guard and its own context key are read", async () => {
    const keys = namedSessionGuard("account", principalOf, {
      scopeOf: (principal) => principal.scopeId,
      contextKeys: { principal: "caller", scopeId: "accountId" },
    });
    const service = createResourceService(memoryNotes(), { name: "note" });
    const app = appFor(
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: true,
        session: keys,
        guardName: "account",
        scopeKey: "accountId",
      }),
    );
    const created = await call(app, {
      ...SIGNED_IN,
      method: "POST",
      path: "/notes",
      body: { title: "a" },
    });
    expect(created.body.scopeId).toBe("acct_1");
    expect((await call(app, { path: "/notes" })).status).toBe(401);
  });

  test("refuses a public operation on a scoped resource, and session routes with no guard", () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    expect(() =>
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: true,
        session,
        guards: { list: ROUTE_GUARD.public },
      }),
    ).toThrow(ResourceConfigError);
    expect(() =>
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: false,
      }),
    ).toThrow("pass its plugin as session");
  });
});

describe("createResourceRoutes options", () => {
  test("a guard plugin that does not register guardName is refused, never left public", () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    const apiKey = namedSessionGuard("apiKey", () => null);
    expect(() =>
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: false,
        session: apiKey,
      }),
    ).toThrow('registers no "session" route option');
    expect(() =>
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: false,
        session: apiKey,
        guardName: "apiKey",
      }),
    ).not.toThrow();
  });

  test("idParams, status, paths, listParams and listResponse reach the routes", async () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    const app = appFor(
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: true,
        session,
        idParams: t.Object({ id: t.String({ minLength: 1 }) }),
        status: { created: 200, deleted: 200 },
        paths: { collection: "/all", item: "/one/:id" },
        listParams: { cursor: "after", limit: "size" },
        listResponse: (page) => ({ rows: page.items }),
      }),
    );
    const created = await call(app, {
      ...SIGNED_IN,
      method: "POST",
      path: "/notes/all",
      body: { title: "a" },
    });
    expect(created.status).toBe(200);
    expect(
      (await call(app, { ...SIGNED_IN, path: "/notes/one/not-a-uuid" })).status,
    ).toBe(404);
    const listed = await call(app, {
      ...SIGNED_IN,
      path: "/notes/all?size=many",
    });
    expect(listed.status).toBe(422);
    const page = await call(app, {
      ...SIGNED_IN,
      path: "/notes/all?size=5&after=x",
    });
    expect(page.body).toEqual({ rows: [created.body] });
    const deleted = await call(app, {
      ...SIGNED_IN,
      method: "DELETE",
      path: `/notes/one/${created.body.id}`,
    });
    expect(deleted.status).toBe(200);
  });

  test("an item path without :id is refused", () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    expect(() =>
      createResourceRoutes({
        prefix: "/notes",
        service,
        schemas,
        scoped: true,
        session,
        paths: { collection: "", item: "/:slug" },
      }),
    ).toThrow(ResourceConfigError);
  });
});
