import { describe, expect, test } from "bun:test";
import { type AnalyticsPort, noopAnalytics } from "@anbase/analytics";
import {
  analyticsCapturePlugin,
  analyticsContextAround,
  analyticsFlushAround,
  composeWorkerArounds,
  createElysiaApp,
  type WorkerAround,
  type WorkerExecutionContext,
} from "../src/index";

type RecordingPort = AnalyticsPort & { log: string[] };

function recordingPort(flushResult: () => Promise<void>): RecordingPort {
  const log: string[] = [];
  return {
    ...noopAnalytics(),
    log,
    capture(event) {
      log.push(`capture:${event.event}`);
    },
    withContext(_data, fn) {
      return fn();
    },
    getContext() {
      return { distinctId: "u1" };
    },
    flush() {
      log.push("flush");
      return flushResult();
    },
  };
}

function recordingContext(): WorkerExecutionContext & {
  pending: Promise<unknown>[];
} {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {},
  };
}

function captureWorker(port: AnalyticsPort, around: WorkerAround) {
  return createElysiaApp(
    "cloudflare-worker",
    (app) => app.use(analyticsCapturePlugin(port)).get("/ping", () => "pong"),
    { around },
  );
}

const ping = () => new Request("http://localhost/ping");
const resolved = () => Promise.resolve();

describe("analyticsFlushAround", () => {
  test("registers one flush with waitUntil, after the onAfterResponse capture", async () => {
    const port = recordingPort(resolved);
    const ctx = recordingContext();
    const worker = captureWorker(port, analyticsFlushAround(port));

    const response = await worker.fetch(ping(), undefined, ctx);
    expect(ctx.pending).toHaveLength(1);
    await Promise.all(ctx.pending);

    expect(await response.text()).toBe("pong");
    expect(port.log).toEqual(["capture:api_request", "flush"]);
  });

  test("composes with analyticsContextAround in either order", async () => {
    for (const order of ["flush-outer", "context-outer"] as const) {
      const port = recordingPort(resolved);
      const ctx = recordingContext();
      const flush = analyticsFlushAround(port);
      const context = analyticsContextAround(port, {
        resolveContext: () => ({ distinctId: "u1" }),
      });
      const layers =
        order === "flush-outer" ? [flush, context] : [context, flush];
      const worker = captureWorker(port, composeWorkerArounds(...layers));

      await worker.fetch(ping(), undefined, ctx);
      await Promise.all(ctx.pending);

      expect(port.log).toEqual(["capture:api_request", "flush"]);
    }
  });

  test("still flushes when an inner layer throws", async () => {
    const port = recordingPort(resolved);
    const ctx = recordingContext();
    const failure = new Error("inner layer failed");
    const failing: WorkerAround = () => Promise.reject(failure);
    const worker = captureWorker(
      port,
      composeWorkerArounds(analyticsFlushAround(port), failing),
    );

    await expect(worker.fetch(ping(), undefined, ctx)).rejects.toBe(failure);
    await Promise.all(ctx.pending);

    expect(port.log).toEqual(["flush"]);
  });

  test("hands a failed flush to onFlushError and keeps waitUntil's promise fulfilled", async () => {
    const failure = new Error("provider unreachable");
    const port = recordingPort(() => Promise.reject(failure));
    const ctx = recordingContext();
    const errors: unknown[] = [];
    const worker = captureWorker(
      port,
      analyticsFlushAround(port, {
        onFlushError: (error) => errors.push(error),
      }),
    );

    await worker.fetch(ping(), undefined, ctx);
    const settled = await Promise.allSettled(ctx.pending);

    expect(settled.map((result) => result.status)).toEqual(["fulfilled"]);
    expect(errors).toEqual([failure]);
  });

  test("drops a failed flush by default", async () => {
    const port = recordingPort(() => Promise.reject(new Error("down")));
    const ctx = recordingContext();
    const worker = captureWorker(port, analyticsFlushAround(port));

    await worker.fetch(ping(), undefined, ctx);
    const settled = await Promise.allSettled(ctx.pending);

    expect(settled.map((result) => result.status)).toEqual(["fulfilled"]);
  });

  test("keeps waitUntil's promise fulfilled when onFlushError throws", async () => {
    const port = recordingPort(() => Promise.reject(new Error("down")));
    const ctx = recordingContext();
    const worker = captureWorker(
      port,
      analyticsFlushAround(port, {
        onFlushError: () => {
          throw new Error("logger broke");
        },
      }),
    );

    await worker.fetch(ping(), undefined, ctx);
    const settled = await Promise.allSettled(ctx.pending);

    expect(settled.map((result) => result.status)).toEqual(["fulfilled"]);
  });

  test("hands the flush to a waitUntil option instead of the Worker context", async () => {
    const port = recordingPort(resolved);
    const ctx = recordingContext();
    const given: Promise<void>[] = [];
    const worker = captureWorker(
      port,
      analyticsFlushAround(port, {
        waitUntil: (promise) => given.push(promise),
      }),
    );

    await worker.fetch(ping(), undefined, ctx);
    await Promise.all(given);

    expect(given).toHaveLength(1);
    expect(ctx.pending).toEqual([]);
    expect(port.log).toEqual(["capture:api_request", "flush"]);
  });

  test("flushes once an afterResponse option resolves", async () => {
    const port = recordingPort(resolved);
    const ctx = recordingContext();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const worker = captureWorker(
      port,
      analyticsFlushAround(port, { afterResponse: () => gate }),
    );

    await worker.fetch(ping(), undefined, ctx);
    await Bun.sleep(20);
    expect(port.log).toEqual(["capture:api_request"]);

    release();
    await Promise.all(ctx.pending);
    expect(port.log).toEqual(["capture:api_request", "flush"]);
  });

  test("flushes in the background when there is no execution context", async () => {
    const port = recordingPort(resolved);
    const worker = captureWorker(port, analyticsFlushAround(port));

    await worker.fetch(ping());
    await Bun.sleep(20);

    expect(port.log).toEqual(["capture:api_request", "flush"]);
  });
});
