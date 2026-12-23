import { describe, expect, test } from "bun:test";
import { NotFoundError as AnbaseNotFoundError, AppError } from "@anbase/errors";
import { createLogger, REQUEST_ID_HEADER } from "@anbase/logger";
import { Elysia } from "elysia";
import {
  accessLogPlugin,
  createProbeMatcher,
  createRequestIdPlugin,
  type ErrorResolver,
  errorPlugin,
  isProbePath,
  requestIdPlugin,
} from "../src/index";

const app = new Elysia().use(requestIdPlugin).get("/", ({ requestId }) => ({
  requestId,
}));

describe("requestIdPlugin", () => {
  test("echoes the id it assigned", async () => {
    const response = await app.handle(new Request("http://localhost/"));
    const body = (await response.json()) as { requestId: string };
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe(body.requestId);
  });

  test("adopts a well-formed supplied id", async () => {
    const request = new Request("http://localhost/", {
      headers: { [REQUEST_ID_HEADER]: "supplied-request-id" },
    });
    const response = await app.handle(request);
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe("supplied-request-id");
  });

  test("refuses a malformed supplied id", async () => {
    const request = new Request("http://localhost/", {
      headers: { [REQUEST_ID_HEADER]: "tiny" },
    });
    const response = await app.handle(request);
    expect(response.headers.get(REQUEST_ID_HEADER)).not.toBe("tiny");
  });

  test("sets a request id even for a route that matches nothing", async () => {
    const response = await app.handle(new Request("http://localhost/nope"));
    expect(response.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });

  test("uses a custom generator when no adoptable id is supplied", async () => {
    const customApp = new Elysia()
      .use(createRequestIdPlugin({ generate: () => "custom-request-id" }))
      .get("/", ({ requestId }) => ({ requestId }));
    const response = await customApp.handle(new Request("http://localhost/"));
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe("custom-request-id");
  });

  test("still adopts a well-formed supplied id over the custom generator", async () => {
    const customApp = new Elysia()
      .use(createRequestIdPlugin({ generate: () => "custom-request-id" }))
      .get("/", ({ requestId }) => ({ requestId }));
    const request = new Request("http://localhost/", {
      headers: { [REQUEST_ID_HEADER]: "supplied-request-id" },
    });
    const response = await customApp.handle(request);
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe("supplied-request-id");
  });
});

function silentLogger() {
  return createLogger({ name: "test", level: "silent" });
}

describe("errorPlugin", () => {
  test("maps a thrown AppError to its own code and status", async () => {
    const logger = silentLogger();
    const errApp = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger))
      .get("/missing", () => {
        throw new AnbaseNotFoundError("invoice not found");
      });

    const response = await errApp.handle(
      new Request("http://localhost/missing"),
    );
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("not_found");
    expect(body.message).toBe("invoice not found");
  });

  test("masks an unclassified thrown error as internal", async () => {
    const logger = silentLogger();
    const errApp = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger))
      .get("/boom", () => {
        throw new Error("db password was wrong");
      });

    const response = await errApp.handle(new Request("http://localhost/boom"));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("internal");
    expect(body.message).not.toContain("password");
  });

  test("maps an unmatched route to a not_found body", async () => {
    const logger = silentLogger();
    const errApp = new Elysia().use(requestIdPlugin).use(errorPlugin(logger));

    const response = await errApp.handle(
      new Request("http://localhost/does-not-exist"),
    );
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string; requestId: string };
    expect(body.code).toBe("not_found");
    expect(body.requestId).toBeTruthy();
  });

  class UpstreamError extends Error {}

  test("maps an error the resolver claims to its returned AppError", async () => {
    const logger = silentLogger();
    const resolve: ErrorResolver = (error) =>
      error instanceof UpstreamError
        ? new AppError("provider_failure", error.message)
        : undefined;
    const errApp = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger, { resolve }))
      .get("/boom", () => {
        throw new UpstreamError("upstream is down");
      });

    const response = await errApp.handle(new Request("http://localhost/boom"));
    expect(response.status).toBe(502);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("provider_failure");
    expect(body.message).toBe("upstream is down");
  });

  test("falls through to unclassified when the resolver declines", async () => {
    const logger = silentLogger();
    const resolve: ErrorResolver = () => undefined;
    const errApp = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger, { resolve }))
      .get("/boom", () => {
        throw new Error("db password was wrong");
      });

    const response = await errApp.handle(new Request("http://localhost/boom"));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("internal");
    expect(body.message).not.toContain("password");
  });

  class VendorError extends Error {}

  test("a resolve stays scoped to its own group when two groups configure errorPlugin differently", async () => {
    const logger = silentLogger();
    const resolveUpstream: ErrorResolver = (error) =>
      error instanceof UpstreamError
        ? new AppError("provider_failure", error.message)
        : undefined;
    const resolveVendor: ErrorResolver = (error) =>
      error instanceof VendorError
        ? new AppError("conflict", error.message)
        : undefined;

    const app2 = new Elysia()
      .use(requestIdPlugin)
      .group("/upstream", (group) =>
        group
          .use(errorPlugin(logger, { resolve: resolveUpstream }))
          .get("/boom", () => {
            throw new UpstreamError("upstream is down");
          }),
      )
      .group("/vendor", (group) =>
        group
          .use(errorPlugin(logger, { resolve: resolveVendor }))
          .get("/boom", () => {
            throw new VendorError("vendor conflict");
          }),
      );

    const upstreamResponse = await app2.handle(
      new Request("http://localhost/upstream/boom"),
    );
    expect(upstreamResponse.status).toBe(502);
    expect(((await upstreamResponse.json()) as { code: string }).code).toBe(
      "provider_failure",
    );

    const vendorResponse = await app2.handle(
      new Request("http://localhost/vendor/boom"),
    );
    expect(vendorResponse.status).toBe(409);
    expect(((await vendorResponse.json()) as { code: string }).code).toBe(
      "conflict",
    );
  });

  // Not a regression test for the seed fix below - `.group()` gives each
  // branch its own Elysia instance, and Elysia's dedup-by-name+seed registry
  // lives on the instance `.use()` was called on, so two `errorPlugin`s in
  // separate groups never share a registry and would never collide even
  // with the pre-fix seed. Verified directly: reverting the seed fix still
  // leaves the test above passing. Kept because it's the realistic pattern
  // (one `resolve` per route group) and worth proving works.

  test("two errorPlugins sharing a logger register as distinct instances, not one collapsed onto the other", async () => {
    // Sibling `.use()` calls on the *same* instance are the one topology
    // where the pre-fix seed (logger only) actually collides - confirmed
    // against elysia@1.4.30's own dependency-tracking (`this.dependencies`
    // in `use()`, `packages/elysia/node_modules/elysia/dist/index.mjs`).
    // HTTP behavior can't observe the difference here, though: Elysia's
    // onError takes the first handler that returns a defined value, and
    // `errorPlugin`'s own handler always does (it falls back to the raw
    // error rather than returning `undefined`) - so a second sibling's
    // `resolve` is unreachable regardless of the seed fix. The only visible
    // effect of the fix is that the second registration exists at all
    // instead of vanishing silently, which is why this checks the
    // registration count directly rather than a response.
    const logger = silentLogger();
    const resolveA: ErrorResolver = () => undefined;
    const resolveB: ErrorResolver = () => undefined;

    const app3 = new Elysia()
      .use(errorPlugin(logger, { resolve: resolveA }))
      .use(errorPlugin(logger, { resolve: resolveB }));

    const registered = (
      app3 as unknown as {
        dependencies: Record<string, unknown[]>;
      }
    ).dependencies["anbase-error"];
    expect(registered).toHaveLength(2);
  });
});

describe("isProbePath", () => {
  test("matches a known scanner path", () => {
    expect(isProbePath("/wp-content/uploads/")).toBe(true);
  });

  test("matches case-insensitively", () => {
    expect(isProbePath("/WP-ADMIN/setup-config.php")).toBe(true);
  });

  test("does not match an ordinary application path", () => {
    expect(isProbePath("/api/users/42")).toBe(false);
  });

  test("matches cloud-credential scanning paths", () => {
    expect(isProbePath("/gcp-credentials.json")).toBe(true);
    expect(isProbePath("/firebase-adminsdk.json")).toBe(true);
    expect(isProbePath("/application_default_credentials.json")).toBe(true);
  });

  test("matches cloud-credential scanning paths case-insensitively", () => {
    expect(isProbePath("/GCP-KEY.JSON")).toBe(true);
    expect(isProbePath("/Google-Credentials.json")).toBe(true);
  });
});

describe("createProbeMatcher", () => {
  test("matches the default patterns with no extras", () => {
    const matcher = createProbeMatcher();
    expect(matcher("/wp-admin/setup.php")).toBe(true);
    expect(matcher("/api/users/42")).toBe(false);
  });

  test("matches both defaults and extra patterns", () => {
    const matcher = createProbeMatcher(["/custom-noise"]);
    expect(matcher("/wp-admin/setup.php")).toBe(true);
    expect(matcher("/custom-noise")).toBe(true);
    expect(matcher("/api/users/42")).toBe(false);
  });

  test("has a distinct identity from isProbePath even with no extras", () => {
    const matcher = createProbeMatcher();
    expect(matcher).not.toBe(isProbePath);
  });

  test("a matcher built from only custom patterns is distinct from isProbePath", () => {
    const matcher = createProbeMatcher(["/legacy-admin"]);
    expect(matcher).not.toBe(isProbePath);
  });
});

describe("accessLogPlugin", () => {
  test("logs one line per response with method, path and status", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger))
      .get("/ping", () => "pong");

    await logApp.handle(new Request("http://localhost/ping"));
    // onAfterResponse runs after the Response is handed back, detached from
    // handle()'s own promise - give it a tick to fire.
    await Bun.sleep(10);
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as {
      method: string;
      path: string;
      status: number;
    };
    expect(entry.method).toBe("GET");
    expect(entry.path).toBe("/ping");
    expect(entry.status).toBe(200);
  });

  test("skips a configured path", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger, { skipPaths: ["/healthz"] }))
      .get("/healthz", () => "ok");

    await logApp.handle(new Request("http://localhost/healthz"));
    expect(lines).toHaveLength(0);
  });

  test("logs the status of a Response the handler returns itself", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger))
      .get("/forbidden", () => new Response(null, { status: 403 }));

    const response = await logApp.handle(
      new Request("http://localhost/forbidden"),
    );
    await Bun.sleep(10);
    expect(response.status).toBe(403);
    const entry = JSON.parse(lines[0] ?? "{}") as { status: number };
    expect(entry.status).toBe(403);
  });

  test("still logs a route that matches nothing", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger));

    await logApp.handle(new Request("http://localhost/nope"));
    await Bun.sleep(10);
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as { status: number };
    expect(entry.status).toBe(404);
  });

  test("two mounts sharing a logger but differing skipPaths do not collapse into one", async () => {
    // Both instances must be mounted as siblings on the same Elysia
    // instance, before any route - Elysia's dedup-by-name+seed registry
    // lives on the instance `.use()` was called on, so two calls scoped to
    // separate `.group()` branches would never collide regardless of seed
    // (each branch gets its own registry) and would prove nothing about
    // this fix.
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });

    const app = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger, { skipPaths: ["/quiet-a"] }))
      .use(accessLogPlugin(logger, { skipPaths: ["/quiet-b"] }))
      .get("/quiet-a", () => "ok")
      .get("/quiet-b", () => "ok")
      .get("/loud", () => "ok");

    await app.handle(new Request("http://localhost/quiet-a"));
    await app.handle(new Request("http://localhost/quiet-b"));
    await app.handle(new Request("http://localhost/loud"));
    await Bun.sleep(10);

    // onAfterResponse hooks don't short-circuit each other (unlike onError),
    // so both surviving instances independently log anything their own
    // skipPaths doesn't cover: /loud (skipped by neither) logs twice, each
    // quiet path logs once (from whichever instance wasn't told to skip it).
    // Collapsed onto one instance, /loud would log once and one quiet path
    // would log zero - the split before the fix.
    const paths = lines.map(
      (line) => (JSON.parse(line) as { path: string }).path,
    );
    expect(paths.sort()).toEqual(["/loud", "/loud", "/quiet-a", "/quiet-b"]);
  });

  test("a matching isProbe logs one warn line, not an info line plus a second warn", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger, { isProbe: isProbePath }))
      .get("/wp-admin/setup-config.php", () => "not today");

    await logApp.handle(
      new Request("http://localhost/wp-admin/setup-config.php"),
    );
    await Bun.sleep(10);

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as {
      level: number;
      type?: string;
    };
    expect(entry.level).toBe(40); // pino warn
    expect(entry.type).toBe("scanner");
  });

  test("isProbe unset leaves every path at the usual info line", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger))
      .get("/wp-admin/setup-config.php", () => "not today");

    await logApp.handle(
      new Request("http://localhost/wp-admin/setup-config.php"),
    );
    await Bun.sleep(10);

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as {
      level: number;
      type?: string;
    };
    expect(entry.level).toBe(30); // pino info
    expect(entry.type).toBeUndefined();
  });

  test("two mounts sharing a logger but differing isProbe do not collapse into one", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const flagAll = () => true;
    const flagNone = () => false;

    const app = new Elysia()
      .use(requestIdPlugin)
      .use(accessLogPlugin(logger, { isProbe: flagAll }))
      .use(accessLogPlugin(logger, { isProbe: flagNone }))
      .get("/ping", () => "pong");

    await app.handle(new Request("http://localhost/ping"));
    await Bun.sleep(10);

    // Both surviving instances log independently: one at warn (flagAll),
    // one at info (flagNone). Collapsed onto one instance, this would be a
    // single line at whichever level the surviving mount used.
    const levels = lines
      .map((line) => (JSON.parse(line) as { level: number }).level)
      .sort();
    expect(levels).toEqual([30, 40]);
  });

  test("standalone use of a custom generate produces a matching logged request id", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const logApp = new Elysia()
      .use(accessLogPlugin(logger, { generate: () => "custom-request-id" }))
      .get("/ping", () => "pong");

    await logApp.handle(new Request("http://localhost/ping"));
    await Bun.sleep(10);

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as { requestId: string };
    expect(entry.requestId).toBe("custom-request-id");
  });

  test("two mounts sharing a logger but differing generate do not collapse into one", async () => {
    // trackRequest is idempotent (first plugin to see the request wins), so
    // both lines carry the first mount's id - the fix under test is that
    // both instances' onAfterResponse hooks still fire (two lines), not that
    // the id itself differs.
    const lines: string[] = [];
    const logger = createLogger({
      name: "test",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });

    const app = new Elysia()
      .use(accessLogPlugin(logger, { generate: () => "id-a" }))
      .use(accessLogPlugin(logger, { generate: () => "id-b" }))
      .get("/ping", () => "pong");

    await app.handle(new Request("http://localhost/ping"));
    await Bun.sleep(10);

    expect(lines).toHaveLength(2);
    const requestIds = lines.map(
      (line) => (JSON.parse(line) as { requestId: string }).requestId,
    );
    expect(requestIds).toEqual(["id-a", "id-a"]);
  });
});
