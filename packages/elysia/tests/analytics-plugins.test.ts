import { describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import type {
  AnalyticsContext,
  AnalyticsPort,
  CaptureEvent,
} from "@anbase/analytics";
import { Elysia } from "elysia";
import {
  analyticsCapturePlugin,
  analyticsContextPlugin,
  requestIdPlugin,
} from "../src/index";

/**
 * Backed by a real AsyncLocalStorage, the same mechanism posthog-node's own
 * `enterContext`/`getContext` use - a fake that just wrote to a shared
 * variable would prove nothing about the concurrency question this plugin
 * pair depends on.
 */
function fakeAlsAnalyticsPort(): AnalyticsPort & { captured: CaptureEvent[] } {
  const store = new AsyncLocalStorage<AnalyticsContext>();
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

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("waitUntil: timed out");
    }
    await Bun.sleep(5);
  }
}

describe("analytics plugins: concurrency safety", () => {
  test("enterContext stays request-scoped across onRequest -> handler -> onAfterResponse under concurrent load", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = new Elysia()
      .use(
        analyticsContextPlugin(port, {
          resolveContext: (request) => ({
            distinctId:
              new URL(request.url).searchParams.get("id") ?? undefined,
          }),
        }),
      )
      .use(analyticsCapturePlugin(port, { shouldCapture: () => true }))
      .get("/ping", async () => {
        // Widens the window for a race, mirroring a real handler awaiting a
        // DB call between onRequest and onAfterResponse.
        await Bun.sleep(Math.random() * 10);
        return "pong";
      });

    const total = 200;
    await Promise.all(
      Array.from({ length: total }, (_, i) =>
        app.handle(new Request(`http://localhost/ping?id=user-${i}`)),
      ),
    );
    await waitUntil(() => port.captured.length === total);

    const distinctIds = port.captured.map((event) => event.distinctId);
    // A leak manifests as a duplicate (two requests' contexts collided) or a
    // missing id (one request's context got overwritten by another's)
    // before its own capture read it - either shows up as this set having
    // fewer than `total` members.
    expect(new Set(distinctIds).size).toBe(total);
    for (let i = 0; i < total; i++) {
      expect(distinctIds).toContain(`user-${i}`);
    }
  });
});

describe("analyticsContextPlugin", () => {
  test("enters the resolver's own output on every request", async () => {
    const port = fakeAlsAnalyticsPort();
    const seen: (AnalyticsContext | undefined)[] = [];
    const app = new Elysia()
      .use(
        analyticsContextPlugin(port, {
          resolveContext: (request) => ({
            distinctId: request.headers.get("x-distinct-id") ?? undefined,
            sessionId: request.headers.get("x-session-id") ?? undefined,
          }),
        }),
      )
      .get("/ping", () => {
        seen.push(port.getContext());
        return "pong";
      });

    await app.handle(
      new Request("http://localhost/ping", {
        headers: { "x-distinct-id": "u1", "x-session-id": "s1" },
      }),
    );

    expect(seen).toEqual([{ distinctId: "u1", sessionId: "s1" }]);
  });

  test("two mounts sharing a port but differing resolveContext do not collapse into one", async () => {
    const port = fakeAlsAnalyticsPort();
    const seenA: (AnalyticsContext | undefined)[] = [];
    const seenB: (AnalyticsContext | undefined)[] = [];

    const app = new Elysia()
      .use(
        analyticsContextPlugin(port, {
          resolveContext: () => {
            seenA.push({ distinctId: "from-a" });
            return { distinctId: "from-a" };
          },
        }),
      )
      .use(
        analyticsContextPlugin(port, {
          resolveContext: () => {
            seenB.push({ distinctId: "from-b" });
            return { distinctId: "from-b" };
          },
        }),
      )
      .get("/ping", () => "pong");

    await app.handle(new Request("http://localhost/ping"));

    expect(seenA).toHaveLength(1);
    expect(seenB).toHaveLength(1);
  });
});

describe("analyticsCapturePlugin", () => {
  function appWith(
    port: AnalyticsPort,
    options?: Parameters<typeof analyticsCapturePlugin>[1],
  ) {
    return new Elysia()
      .use(requestIdPlugin)
      .use(
        analyticsContextPlugin(port, {
          resolveContext: (request) => ({
            distinctId: request.headers.get("x-distinct-id") ?? undefined,
          }),
        }),
      )
      .use(analyticsCapturePlugin(port, options))
      .get("/ping", () => "pong")
      .get("/healthz", () => "ok");
  }

  test("captures with the default event name and properties when a distinctId is present", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port);

    await app.handle(
      new Request("http://localhost/ping", {
        headers: { "x-distinct-id": "u1" },
      }),
    );
    await waitUntil(() => port.captured.length === 1);

    expect(port.captured[0]).toEqual({
      event: "api_request",
      distinctId: "u1",
      properties: { method: "GET", path: "/ping", status: 200 },
    });
  });

  test("captures the status of a Response the handler returns itself", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port).get(
      "/forbidden",
      () => new Response(null, { status: 403 }),
    );

    await app.handle(
      new Request("http://localhost/forbidden", {
        headers: { "x-distinct-id": "u1" },
      }),
    );
    await waitUntil(() => port.captured.length === 1);

    expect(port.captured[0]?.properties).toEqual({
      method: "GET",
      path: "/forbidden",
      status: 403,
    });
  });

  test("skips an anonymous caller by default", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port);

    await app.handle(new Request("http://localhost/ping"));
    await Bun.sleep(10);

    expect(port.captured).toHaveLength(0);
  });

  test("skips a configured path even with a distinctId present", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port, { skipPaths: ["/healthz"] });

    await app.handle(
      new Request("http://localhost/healthz", {
        headers: { "x-distinct-id": "u1" },
      }),
    );
    await Bun.sleep(10);

    expect(port.captured).toHaveLength(0);
  });

  test("honors an overridden eventName and properties", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port, {
      eventName: "custom_event",
      properties: (input) => ({ statusOnly: input.status }),
    });

    await app.handle(
      new Request("http://localhost/ping", {
        headers: { "x-distinct-id": "u1" },
      }),
    );
    await waitUntil(() => port.captured.length === 1);

    expect(port.captured[0]).toEqual({
      event: "custom_event",
      distinctId: "u1",
      properties: { statusOnly: 200 },
    });
  });

  test("honors an overridden shouldCapture", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = appWith(port, { shouldCapture: () => true });

    await app.handle(new Request("http://localhost/ping"));
    await waitUntil(() => port.captured.length === 1);

    expect(port.captured[0]?.distinctId).toBeUndefined();
  });

  test("two mounts sharing a port but differing skipPaths do not collapse into one", async () => {
    const port = fakeAlsAnalyticsPort();
    const app = new Elysia()
      .use(
        analyticsCapturePlugin(port, {
          skipPaths: ["/quiet-a"],
          shouldCapture: () => true,
        }),
      )
      .use(
        analyticsCapturePlugin(port, {
          skipPaths: ["/quiet-b"],
          shouldCapture: () => true,
        }),
      )
      .get("/quiet-a", () => "ok")
      .get("/quiet-b", () => "ok")
      .get("/loud", () => "ok");

    await app.handle(new Request("http://localhost/quiet-a"));
    await app.handle(new Request("http://localhost/quiet-b"));
    await app.handle(new Request("http://localhost/loud"));
    await waitUntil(() => port.captured.length === 4);

    const paths = port.captured
      .map((event) => (event.properties?.path as string) ?? "")
      .sort();
    expect(paths).toEqual(["/loud", "/loud", "/quiet-a", "/quiet-b"]);
  });
});
