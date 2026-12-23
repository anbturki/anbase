import { afterEach, describe, expect, test } from "bun:test";
import { getQueryClient } from "../src/get-query-client";

function setWindow(value: unknown): void {
  Object.defineProperty(globalThis, "window", {
    value,
    configurable: true,
    writable: true,
  });
}

function clearWindow(): void {
  Reflect.deleteProperty(globalThis, "window");
}

describe("getQueryClient", () => {
  afterEach(() => {
    clearWindow();
  });

  test("returns a fresh client on every call when window is undefined", () => {
    clearWindow();

    const first = getQueryClient();
    const second = getQueryClient();

    expect(first).not.toBe(second);
  });

  test("returns the same client on every call once window exists", () => {
    setWindow({});

    const first = getQueryClient();
    const second = getQueryClient();

    expect(first).toBe(second);
  });
});
