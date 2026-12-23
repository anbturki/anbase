import { describe, expect, test } from "bun:test";
import {
  type PosthogClientLike,
  posthogAnalyticsWithClient,
} from "../src/adapters/posthog";
import type { AnalyticsContext, CaptureEvent } from "../src/analytics-port";

const WORKERD_ENTER_WITH_ERROR =
  "asyncLocalStorage.enterWith() is not implemented";
const ENVIRONMENT = { name: "environment", value: "test" };

type RecordingClient = PosthogClientLike & {
  captured: CaptureEvent[];
  exceptions: {
    distinctId?: string;
    properties?: Record<string, unknown>;
  }[];
};

/**
 * Keeps no context of its own, as posthog-node's edge build does, and throws
 * from `enterContext` the way its Node build does on workerd, where
 * `enterWith()` is a stub.
 */
function workerdLikeClient(clientContext?: AnalyticsContext): RecordingClient {
  const captured: CaptureEvent[] = [];
  const exceptions: RecordingClient["exceptions"] = [];
  return {
    captured,
    exceptions,
    capture(event) {
      captured.push(event);
    },
    identify() {},
    captureException(_error, distinctId, properties) {
      exceptions.push({ distinctId, properties });
    },
    enterContext() {
      throw new Error(WORKERD_ENTER_WITH_ERROR);
    },
    getContext() {
      return clientContext;
    },
    async flush() {},
    async _shutdown() {},
  };
}

describe("posthog adapter withContext", () => {
  test("never enters the client's enterWith-backed context", () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);

    expect(() =>
      port.withContext({ distinctId: "u1" }, () =>
        port.capture({ event: "e" }),
      ),
    ).not.toThrow();
    expect(() => port.enterContext({ distinctId: "u1" })).toThrow(
      WORKERD_ENTER_WITH_ERROR,
    );
  });

  test("applies the scoped distinctId, sessionId and properties to capture", () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);

    port.withContext(
      { distinctId: "u1", sessionId: "s1", properties: { source: "web" } },
      () => port.capture({ event: "signed_up", properties: { plan: "pro" } }),
    );

    expect(client.captured).toEqual([
      {
        event: "signed_up",
        distinctId: "u1",
        properties: {
          source: "web",
          $session_id: "s1",
          plan: "pro",
          environment: "test",
        },
      },
    ]);
  });

  test("an explicit distinctId and property win over the scope", () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);

    port.withContext(
      { distinctId: "u1", sessionId: "s1", properties: { plan: "free" } },
      () =>
        port.capture({
          event: "e",
          distinctId: "u2",
          properties: { plan: "team", $session_id: "s2" },
        }),
    );

    expect(client.captured[0]?.distinctId).toBe("u2");
    expect(client.captured[0]?.properties).toEqual({
      plan: "team",
      $session_id: "s2",
      environment: "test",
    });
  });

  test("applies the scope to captureException", () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);

    port.withContext({ distinctId: "u1", sessionId: "s1" }, () =>
      port.captureException(new Error("boom"), undefined, { code: 500 }),
    );

    expect(client.exceptions).toEqual([
      {
        distinctId: "u1",
        properties: { $session_id: "s1", code: 500, environment: "test" },
      },
    ]);
  });

  test("outside a scope, calls reach the client unchanged", () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);

    port.capture({ event: "e", properties: { plan: "pro" } });

    expect(client.captured).toEqual([
      { event: "e", properties: { plan: "pro", environment: "test" } },
    ]);
  });

  test("a nested scope inherits what it does not set", () => {
    const port = posthogAnalyticsWithClient(workerdLikeClient(), ENVIRONMENT);

    const inner = port.withContext(
      { distinctId: "u1", sessionId: "s1", properties: { a: 1 } },
      () =>
        port.withContext({ sessionId: "s2", properties: { b: 2 } }, () =>
          port.getContext(),
        ),
    );

    expect(inner).toEqual({
      distinctId: "u1",
      sessionId: "s2",
      properties: { a: 1, b: 2 },
    });
  });

  test("getContext falls back to the client's context outside a scope", () => {
    const port = posthogAnalyticsWithClient(
      workerdLikeClient({ distinctId: "entered" }),
      ENVIRONMENT,
    );

    expect(port.getContext()).toEqual({ distinctId: "entered" });
    expect(
      port.withContext({ distinctId: "scoped" }, () => port.getContext())
        ?.distinctId,
    ).toBe("scoped");
  });

  test("returns the callback's value, promises included", async () => {
    const port = posthogAnalyticsWithClient(workerdLikeClient(), ENVIRONMENT);

    const value = await port.withContext({ distinctId: "u1" }, async () => 42);

    expect(value).toBe(42);
  });

  test("concurrent scopes stay isolated across awaits", async () => {
    const client = workerdLikeClient();
    const port = posthogAnalyticsWithClient(client, ENVIRONMENT);
    const total = 100;

    await Promise.all(
      Array.from({ length: total }, (_, i) =>
        port.withContext({ distinctId: `user-${i}` }, async () => {
          await Bun.sleep(Math.random() * 5);
          port.capture({ event: "e", properties: { i } });
        }),
      ),
    );

    for (const event of client.captured) {
      expect(event.distinctId).toBe(`user-${event.properties?.i}`);
    }
    expect(client.captured).toHaveLength(total);
  });
});
