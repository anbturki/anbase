import { describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  type AnalyticsContext,
  type AnalyticsPort,
  type CaptureEvent,
  type PosthogClientLike,
  posthogAnalyticsWithClient,
} from "@anbase/analytics";
import { Elysia } from "elysia";
import {
  analyticsCapturePlugin,
  analyticsContextAround,
  analyticsContextPlugin,
  composeWorkerArounds,
  createElysiaApp,
  type ResolveAnalyticsContext,
  type WorkerAround,
  workerEnv,
} from "../src/index";

const WORKERD_ENTER_WITH_ERROR =
  "asyncLocalStorage.enterWith() is not implemented";

/** workerd's AsyncLocalStorage: `run` works, `enterWith` is a throwing stub. */
class WorkerdAsyncLocalStorage<T> extends AsyncLocalStorage<T> {
  override enterWith(_store: T): void {
    throw new Error(WORKERD_ENTER_WITH_ERROR);
  }
}

function workerdAnalyticsPort(): AnalyticsPort & { captured: CaptureEvent[] } {
  const store = new WorkerdAsyncLocalStorage<AnalyticsContext>();
  const captured: CaptureEvent[] = [];
  return {
    kind: "noop",
    captured,
    capture(event) {
      captured.push(event);
    },
    identify() {},
    captureException() {},
    enterContext(data) {
      store.enterWith(data);
    },
    withContext(data, fn) {
      return store.run(data, fn);
    },
    getContext() {
      return store.getStore();
    },
    async flush() {},
    async shutdown() {},
  };
}

/** posthog-node's edge build keeps no context: getContext is always empty. */
function edgeClient(): PosthogClientLike & { captured: CaptureEvent[] } {
  const captured: CaptureEvent[] = [];
  return {
    captured,
    capture(event) {
      captured.push(event);
    },
    identify() {},
    captureException() {},
    enterContext() {},
    getContext() {
      return undefined;
    },
    async flush() {},
    async _shutdown() {},
  };
}

const fromQuery: ResolveAnalyticsContext = (request) => {
  const params = new URL(request.url).searchParams;
  return {
    distinctId: params.get("id") ?? undefined,
    sessionId: params.get("session") ?? undefined,
  };
};

async function waitUntil(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("waitUntil: timed out");
    await Bun.sleep(5);
  }
}

function captureWorker(port: AnalyticsPort, around: WorkerAround) {
  return createElysiaApp(
    "cloudflare-worker",
    (app) =>
      app.use(analyticsCapturePlugin(port)).get("/ping", async () => {
        await Bun.sleep(Math.random() * 10);
        return port.getContext()?.distinctId ?? "none";
      }),
    { around },
  );
}

describe("analyticsContextAround", () => {
  test("analyticsContextPlugin fails where enterWith is a stub", async () => {
    const port = workerdAnalyticsPort();
    const app = new Elysia()
      .use(analyticsContextPlugin(port, { resolveContext: fromQuery }))
      .get("/ping", () => "pong");

    const response = await app.handle(
      new Request("http://localhost/ping?id=u1"),
    );

    expect(await response.text()).toContain(WORKERD_ENTER_WITH_ERROR);
  });

  test("scopes the request with run where enterWith is a stub", async () => {
    const port = workerdAnalyticsPort();
    const worker = captureWorker(
      port,
      analyticsContextAround(port, { resolveContext: fromQuery }),
    );

    const response = await worker.fetch(
      new Request("http://localhost/ping?id=u1"),
    );
    await waitUntil(() => port.captured.length === 1);

    expect(await response.text()).toBe("u1");
    expect(port.captured[0]?.distinctId).toBe("u1");
  });

  test("stays request-scoped under concurrent load", async () => {
    const port = workerdAnalyticsPort();
    const worker = captureWorker(
      port,
      analyticsContextAround(port, { resolveContext: fromQuery }),
    );
    const total = 100;

    const bodies = await Promise.all(
      Array.from({ length: total }, (_, i) =>
        worker
          .fetch(new Request(`http://localhost/ping?id=user-${i}`))
          .then((response) => response.text()),
      ),
    );
    await waitUntil(() => port.captured.length === total);

    expect(bodies).toEqual(
      Array.from({ length: total }, (_, i) => `user-${i}`),
    );
    const captured = new Set(port.captured.map((event) => event.distinctId));
    expect(captured.size).toBe(total);
  });

  test("gives the PostHog adapter a context even with an edge client that keeps none", async () => {
    const client = edgeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "test",
    });
    const worker = captureWorker(
      port,
      analyticsContextAround(port, { resolveContext: fromQuery }),
    );

    await worker.fetch(new Request("http://localhost/ping?id=u1&session=s1"));
    await waitUntil(() => client.captured.length === 1);

    expect(client.captured[0]?.distinctId).toBe("u1");
    expect(client.captured[0]?.properties).toMatchObject({
      $session_id: "s1",
      environment: "test",
    });
  });

  test("composes inside the Worker scope with other layers", async () => {
    const port = workerdAnalyticsPort();
    const seen: string[] = [];
    const tagging: WorkerAround = (next) => {
      seen.push(workerEnv<{ TAG: string }>().TAG);
      return next();
    };
    const worker = captureWorker(
      port,
      composeWorkerArounds(
        tagging,
        analyticsContextAround(port, { resolveContext: fromQuery }),
      ),
    );

    const response = await worker.fetch(
      new Request("http://localhost/ping?id=u1"),
      { TAG: "blue" },
    );

    expect(await response.text()).toBe("u1");
    expect(seen).toEqual(["blue"]);
  });
});
