import { describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { AppError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { Elysia } from "elysia";
import {
  composeWorkerArounds,
  createElysiaApp,
  errorPlugin,
  runInWorkerScope,
  type WorkerAround,
  type WorkerExecutionContext,
  WorkerScopeMissingError,
  workerContext,
  workerEnv,
} from "../src/index";

type Env = { TAG: string };

const tagOf = () => workerEnv<Env>().TAG;
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeContext(): WorkerExecutionContext & { waited: number } {
  return {
    waited: 0,
    waitUntil() {
      this.waited += 1;
    },
    passThroughOnException() {},
  };
}

const probeWorker = createElysiaApp("cloudflare-worker", (app) =>
  app
    .onError(({ code }) => ({ code: String(code), onError: tagOf() }))
    .derive(() => ({ derivedTag: tagOf() }))
    .get("/probe", async ({ derivedTag, query }) => {
      const sync = tagOf();
      await tick(Number(query.ms ?? 0));
      return { derivedTag, sync, afterAwait: tagOf() };
    })
    .get("/boom", () => {
      throw new Error("boom");
    })
    .get("/wait", () => {
      workerContext().waitUntil(Promise.resolve());
      return "ok";
    }),
);

const call = (path: string, env?: Env, ctx?: WorkerExecutionContext) =>
  probeWorker.fetch(new Request(`http://localhost${path}`), env, ctx);

describe("cloudflare-worker request scope", () => {
  test("env reaches derive and the route, before and after an await", async () => {
    const response = await call("/probe?ms=5", { TAG: "a" });

    expect(await response.json()).toEqual({
      derivedTag: "a",
      sync: "a",
      afterAwait: "a",
    });
  });

  test("env reaches onError for a thrown error and for a 404", async () => {
    const thrown = await call("/boom", { TAG: "err" });
    const missing = await call("/nope", { TAG: "404" });

    expect(await thrown.json()).toEqual({ code: "UNKNOWN", onError: "err" });
    expect(await missing.json()).toEqual({
      code: "NOT_FOUND",
      onError: "404",
    });
  });

  test("the execution context reaches the route", async () => {
    const ctx = fakeContext();

    await call("/wait", { TAG: "ctx" }, ctx);

    expect(ctx.waited).toBe(1);
  });

  test("concurrent requests each see their own env", async () => {
    const tags = ["one", "two", "three", "four", "five"];
    const responses = await Promise.all(
      tags.map((tag, index) =>
        call(`/probe?ms=${(tags.length - index) * 3}`, { TAG: tag }),
      ),
    );
    const bodies = await Promise.all(responses.map((r) => r.json()));

    expect(bodies).toEqual(
      tags.map((tag) => ({ derivedTag: tag, sync: tag, afterAwait: tag })),
    );
  });

  test("fetch(request) without env still serves routes that ignore it", async () => {
    const worker = createElysiaApp("cloudflare-worker", (app) =>
      app.get("/ping", () => "pong"),
    );

    const response = await worker.fetch(new Request("http://localhost/ping"));

    expect(await response.text()).toBe("pong");
  });

  test("returns the compiled app next to fetch", () => {
    expect(Object.keys(probeWorker).sort()).toEqual(["app", "fetch"]);
    expect(typeof probeWorker.app.handle).toBe("function");
  });
});

describe("workerEnv / workerContext outside a request", () => {
  test("workerEnv throws an unclassified error naming the missing part", () => {
    let caught: unknown;
    try {
      workerEnv<Env>();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WorkerScopeMissingError);
    expect(caught).not.toBeInstanceOf(AppError);
    expect((caught as WorkerScopeMissingError).missing).toBe("scope");
    expect((caught as WorkerScopeMissingError).message).toContain(
      "runInWorkerScope",
    );
  });

  test("through errorPlugin the client gets the generic body and the log gets the diagnostic", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    const app = new Elysia()
      .use(errorPlugin(logger))
      .get("/env", () => workerEnv<Env>().TAG);

    const response = await app.handle(new Request("http://localhost/env"));
    const body = (await response.json()) as Record<string, unknown>;
    const logged = JSON.parse(lines[0] ?? "{}") as {
      err?: { message?: string; missing?: string };
    };

    expect(response.status).toBe(500);
    expect(body.code).toBe("internal");
    expect(body.message).toBe("Something went wrong.");
    expect(body.detail).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/scope|runInWorkerScope|Worker/);
    expect(logged.err?.message).toContain("runInWorkerScope");
    expect(logged.err?.missing).toBe("scope");
  });

  test("workerContext throws with no scope", () => {
    expect(() => workerContext()).toThrow(WorkerScopeMissingError);
  });

  test("a scope without env or ctx names the missing part", () => {
    runInWorkerScope({ env: undefined, ctx: undefined }, () => {
      expect(() => workerEnv()).toThrow(
        expect.objectContaining({ missing: "env" }),
      );
      expect(() => workerContext()).toThrow(
        expect.objectContaining({ missing: "ctx" }),
      );
    });
  });

  test("runInWorkerScope makes env readable for non-fetch handlers", () => {
    const tag = runInWorkerScope({ env: { TAG: "cron" }, ctx: undefined }, () =>
      tagOf(),
    );

    expect(tag).toBe("cron");
    expect(() => workerEnv()).toThrow(WorkerScopeMissingError);
  });
});

describe("around", () => {
  test("wraps each request inside the scope and can nest its own", async () => {
    const db = new AsyncLocalStorage<string>();
    const seen: string[] = [];
    const around: WorkerAround = (next, request) => {
      seen.push(`${new URL(request.url).pathname}:${tagOf()}`);
      return db.run(`db-for-${tagOf()}`, next);
    };
    const worker = createElysiaApp(
      "cloudflare-worker",
      (app) => app.get("/db", () => db.getStore() ?? "none"),
      { around },
    );

    const [a, b] = await Promise.all([
      worker.fetch(new Request("http://localhost/db"), { TAG: "a" }),
      worker.fetch(new Request("http://localhost/db"), { TAG: "b" }),
    ]);

    expect(await a.text()).toBe("db-for-a");
    expect(await b.text()).toBe("db-for-b");
    expect(seen).toEqual(["/db:a", "/db:b"]);
  });

  test("can answer without calling next", async () => {
    const worker = createElysiaApp(
      "cloudflare-worker",
      (app) => app.get("/ping", () => "pong"),
      { around: async () => new Response("short", { status: 503 }) },
    );

    const response = await worker.fetch(new Request("http://localhost/ping"));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("short");
  });

  test("composeWorkerArounds runs the first layer outermost", async () => {
    const order: string[] = [];
    const layer =
      (name: string): WorkerAround =>
      async (next) => {
        order.push(`${name}:in`);
        const response = await next();
        order.push(`${name}:out`);
        return response;
      };
    const worker = createElysiaApp(
      "cloudflare-worker",
      (app) =>
        app.get("/ping", () => {
          order.push("route");
          return "pong";
        }),
      { around: composeWorkerArounds(layer("outer"), layer("inner")) },
    );

    await worker.fetch(new Request("http://localhost/ping"), { TAG: "x" });

    expect(order).toEqual([
      "outer:in",
      "inner:in",
      "route",
      "inner:out",
      "outer:out",
    ]);
  });

  test("composeWorkerArounds with no layers just runs the app", async () => {
    const worker = createElysiaApp(
      "cloudflare-worker",
      (app) => app.get("/ping", () => "pong"),
      { around: composeWorkerArounds() },
    );

    const response = await worker.fetch(new Request("http://localhost/ping"));

    expect(await response.text()).toBe("pong");
  });
});
