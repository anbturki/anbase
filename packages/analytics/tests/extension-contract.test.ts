import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { noopAnalytics } from "../src/adapters/noop";
import {
  type PosthogClientLike,
  posthogAnalyticsWithClient,
} from "../src/adapters/posthog";
import type { AnalyticsPort, CaptureEvent } from "../src/analytics-port";
import {
  extendAnalyticsPort,
  extendedCapture,
} from "../src/extend-analytics-port";
import type {
  AnalyticsExtensions,
  AnalyticsFlushInput,
} from "../src/extension-points";

function captureExtensions(
  parts: ContractParts<CaptureEvent, void>,
): AnalyticsExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeCapture: parts.before,
      afterCapture: parts.after,
      onError: parts.onError,
    },
    overrides: { capture: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeCapture: plugin.before },
            overrides: { capture: plugin.override },
          },
        ]
      : [],
  };
}

function flushExtensions(
  parts: ContractParts<AnalyticsFlushInput, void>,
): AnalyticsExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeFlush: parts.before,
      afterFlush: parts.after,
      onError: parts.onError,
    },
    overrides: { flush: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeFlush: plugin.before },
            overrides: { flush: plugin.override },
          },
        ]
      : [],
  };
}

const EVENT: CaptureEvent = { event: "report.viewed", distinctId: "u1" };

// capture() is fire-and-forget, so the contract runs on the promise its
// hooks resolve to; the port-level behaviour is tested below.
const capture: ContractSubject<CaptureEvent, void> = {
  op: "capture",
  points: {
    before: "beforeCapture",
    after: "afterCapture",
    override: "capture",
  },
  input: EVENT,
  replacement: { ...EVENT, properties: { scrubbed: true } },
  result: undefined,
  extend(operation, parts) {
    const port: AnalyticsPort = {
      ...noopAnalytics(),
      capture: (event) => operation(event),
    };
    return extendedCapture(port, captureExtensions(parts));
  },
};

const flush: ContractSubject<AnalyticsFlushInput, void> = {
  op: "flush",
  points: { before: "beforeFlush", after: "afterFlush", override: "flush" },
  input: undefined,
  replacement: undefined,
  result: undefined,
  extend(operation, parts) {
    const port: AnalyticsPort = {
      ...noopAnalytics(),
      flush: () => operation(undefined),
    };
    const extended = extendAnalyticsPort(port, flushExtensions(parts));
    return () => extended.flush();
  },
};

describe("@anbase/analytics extension contract: capture (beforeCapture, afterCapture, onError, capture)", () => {
  for (const contractCase of extensionContractCases(capture)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/analytics extension contract: flush (beforeFlush, afterFlush, onError, flush)", () => {
  for (const contractCase of extensionContractCases(flush)) {
    test(contractCase.name, contractCase.run);
  }
});

function recordingClient(): PosthogClientLike & { captured: CaptureEvent[] } {
  const captured: CaptureEvent[] = [];
  return {
    captured,
    capture(event) {
      captured.push(event);
    },
    identify() {},
    captureException() {},
    enterContext() {},
    getContext: () => undefined,
    flush: async () => {},
    _shutdown: async () => {},
  };
}

const ENVIRONMENT = { name: "environment", value: "test" };

describe("extendAnalyticsPort", () => {
  test("returns the port itself when nothing is added", () => {
    const port = noopAnalytics();
    expect(extendAnalyticsPort(port, {})).toBe(port);
  });

  test("capture never throws, and flush waits for captures still in their hooks", async () => {
    const client = recordingClient();
    const errors: string[] = [];
    const analytics = extendAnalyticsPort(
      posthogAnalyticsWithClient(client, ENVIRONMENT),
      {
        hooks: {
          beforeCapture: async (event) => {
            await Bun.sleep(5);
            if (event.event === "internal") throw new Error("dropped");
            return {
              ...event,
              properties: { ...event.properties, scrubbed: true },
            };
          },
          onError: (_error, context) => {
            errors.push(`${context.op}:${context.phase}`);
          },
        },
      },
    );
    analytics.capture({ event: "internal", distinctId: "u1" });
    analytics.capture({ event: "report.viewed", distinctId: "u1" });
    expect(client.captured).toEqual([]);
    await analytics.flush();
    expect(client.captured.map((event) => event.event)).toEqual([
      "report.viewed",
    ]);
    expect(client.captured[0]?.properties).toEqual({
      scrubbed: true,
      environment: "test",
    });
    expect(errors).toEqual(["capture:before"]);
  });

  test("withContext still reaches a capture whose hooks run after an await", async () => {
    const client = recordingClient();
    const analytics = extendAnalyticsPort(
      posthogAnalyticsWithClient(client, ENVIRONMENT),
      { hooks: { beforeCapture: () => Bun.sleep(1) } },
    );
    analytics.withContext({ distinctId: "scoped-user" }, () =>
      analytics.capture({ event: "report.viewed" }),
    );
    await analytics.shutdown();
    expect(client.captured[0]?.distinctId).toBe("scoped-user");
  });
});
