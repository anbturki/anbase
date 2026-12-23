import { describe, expect, test } from "bun:test";
import { createAnalyticsPort } from "../src/select-analytics-port";

describe("createAnalyticsPort", () => {
  test("dispatches 'posthog' to the posthog adapter", async () => {
    const port = createAnalyticsPort("posthog", {
      apiKey: "phc_test",
      environmentProperty: { name: "environment", value: "test" },
    });
    expect(port.kind).toBe("posthog");
    // Releases the real PostHog client's internal flush timer so it doesn't
    // outlive this test.
    await port.shutdown();
  });
});
