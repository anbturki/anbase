import { describe, expect, mock, test } from "bun:test";

const seenOptions: { host?: string }[] = [];

mock.module("posthog-node", () => ({
  PostHog: class {
    constructor(_apiKey: string, options: { host?: string }) {
      seenOptions.push(options);
    }
    capture(): void {}
    identify(): void {}
    captureException(): void {}
  },
}));

const { posthogAnalytics, POSTHOG_ANALYTICS_DEFAULTS } = await import(
  "../src/adapters/posthog"
);

const environmentProperty = { name: "environment", value: "test" };

describe("posthogAnalytics host default", () => {
  test("an omitted host resolves to POSTHOG_ANALYTICS_DEFAULTS.host", () => {
    posthogAnalytics({ apiKey: "test-key", environmentProperty });
    expect(seenOptions.at(-1)?.host).toBe(POSTHOG_ANALYTICS_DEFAULTS.host);
  });

  test("an explicit host overrides the default", () => {
    posthogAnalytics({
      apiKey: "test-key",
      environmentProperty,
      host: "https://eu.i.posthog.com",
    });
    expect(seenOptions.at(-1)?.host).toBe("https://eu.i.posthog.com");
  });
});
