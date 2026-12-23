import { describe, expect, test } from "bun:test";
import { noopAnalytics } from "../src/adapters/noop";

describe("noopAnalytics", () => {
  test("kind is noop", () => {
    expect(noopAnalytics().kind).toBe("noop");
  });

  test("every method is callable and does nothing observable", async () => {
    const port = noopAnalytics();
    expect(() => port.capture({ event: "x" })).not.toThrow();
    expect(() => port.identify({ distinctId: "1" })).not.toThrow();
    expect(() => port.captureException(new Error("boom"))).not.toThrow();
    expect(() => port.enterContext({ distinctId: "1" })).not.toThrow();
    await expect(port.flush()).resolves.toBeUndefined();
    await expect(port.shutdown()).resolves.toBeUndefined();
  });

  test("getContext is always undefined, even after enterContext", () => {
    const port = noopAnalytics();
    port.enterContext({ distinctId: "1" });
    expect(port.getContext()).toBeUndefined();
  });
});

describe("noopAnalytics withContext", () => {
  test("runs the callback and returns its value, with no context", () => {
    const port = noopAnalytics();
    const result = port.withContext({ distinctId: "1" }, () => ({
      context: port.getContext(),
    }));
    expect(result).toEqual({ context: undefined });
  });
});
