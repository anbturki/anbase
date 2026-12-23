import { describe, expect, test } from "bun:test";
import type { PosthogClientLike } from "../src/adapters/posthog";
import { posthogAnalyticsWithClient } from "../src/adapters/posthog";

function fakeClient(): PosthogClientLike & {
  captureCalls: unknown[];
  identifyCalls: unknown[];
  captureExceptionCalls: unknown[];
  shutdownCalls: number;
  flushCalls: number;
} {
  const captureCalls: unknown[] = [];
  const identifyCalls: unknown[] = [];
  const captureExceptionCalls: unknown[] = [];
  let shutdownCalls = 0;
  let flushCalls = 0;
  let context: { distinctId?: string; sessionId?: string } | undefined;

  return {
    captureCalls,
    identifyCalls,
    captureExceptionCalls,
    get shutdownCalls() {
      return shutdownCalls;
    },
    get flushCalls() {
      return flushCalls;
    },
    capture(event) {
      captureCalls.push(event);
    },
    identify(input) {
      identifyCalls.push(input);
    },
    captureException(error, distinctId, properties) {
      captureExceptionCalls.push({ error, distinctId, properties });
    },
    enterContext(data) {
      context = data;
    },
    getContext() {
      return context;
    },
    async flush() {
      flushCalls += 1;
    },
    async _shutdown() {
      shutdownCalls += 1;
    },
  };
}

describe("posthogAnalyticsWithClient", () => {
  test("kind is posthog", () => {
    const port = posthogAnalyticsWithClient(fakeClient(), {
      name: "environment",
      value: "test",
    });
    expect(port.kind).toBe("posthog");
  });

  test("capture stamps the configured environment property", () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "staging",
    });

    port.capture({
      event: "signed_up",
      distinctId: "u1",
      properties: { plan: "pro" },
    });

    expect(client.captureCalls).toEqual([
      {
        event: "signed_up",
        distinctId: "u1",
        properties: { plan: "pro", environment: "staging" },
      },
    ]);
  });

  test("identify stamps the environment property under a custom name", () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "app_env",
      value: "production",
    });

    port.identify({ distinctId: "u1" });

    expect(client.identifyCalls).toEqual([
      { distinctId: "u1", properties: { app_env: "production" } },
    ]);
  });

  test("captureException stamps the environment property too", () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "staging",
    });
    const error = new Error("boom");

    port.captureException(error, "u1", { code: 500 });

    expect(client.captureExceptionCalls).toEqual([
      {
        error,
        distinctId: "u1",
        properties: { code: 500, environment: "staging" },
      },
    ]);
  });

  test("enterContext/getContext round-trip through the injected client", () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "test",
    });

    port.enterContext({ distinctId: "u1", sessionId: "s1" });

    expect(port.getContext()).toEqual({ distinctId: "u1", sessionId: "s1" });
  });

  test("shutdown calls the client's _shutdown", async () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "test",
    });

    await port.shutdown();

    expect(client.shutdownCalls).toBe(1);
  });

  test("flush flushes the client and leaves it running", async () => {
    const client = fakeClient();
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "test",
    });

    await port.flush();

    expect(client.flushCalls).toBe(1);
    expect(client.shutdownCalls).toBe(0);
  });

  test("flush passes the client's delivery failure to the caller", async () => {
    const client = fakeClient();
    const failure = new Error("network down");
    client.flush = async () => {
      throw failure;
    };
    const port = posthogAnalyticsWithClient(client, {
      name: "environment",
      value: "test",
    });

    await expect(port.flush()).rejects.toBe(failure);
  });
});
