import { describe, expect, test } from "bun:test";
import { createStopSignal } from "../src/index";

describe("createStopSignal", () => {
  test("fans out to every registered handler in order", () => {
    const calls: number[] = [];
    const signal = createStopSignal();
    signal.onStop(() => calls.push(1));
    signal.onStop(() => calls.push(2));
    signal.stop();
    expect(calls).toEqual([1, 2]);
    expect(signal.stopped).toBe(true);
  });

  test("stop is idempotent: a second call does not re-run handlers", () => {
    let count = 0;
    const signal = createStopSignal();
    signal.onStop(() => {
      count++;
    });
    signal.stop();
    signal.stop();
    expect(count).toBe(1);
  });

  test("a handler registered after stop fires immediately", () => {
    const signal = createStopSignal();
    signal.stop();
    let fired = false;
    signal.onStop(() => {
      fired = true;
    });
    expect(fired).toBe(true);
  });
});
