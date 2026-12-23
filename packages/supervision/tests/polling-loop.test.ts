import { describe, expect, test } from "bun:test";
import {
  createFakeClock,
  createStopSignal,
  runPollingLoop,
} from "../src/index";
import { runUntilSettled } from "./helpers";

describe("runPollingLoop", () => {
  test("calls fn repeatedly until the signal stops", async () => {
    const clock = createFakeClock();
    const signal = createStopSignal();
    let calls = 0;

    const loop = runPollingLoop(
      async () => {
        calls++;
        if (calls === 3) signal.stop();
      },
      { tickMs: 10, signal, clock },
    );

    await runUntilSettled(loop, clock);

    expect(calls).toBe(3);
  });

  test("routes a rejected fn to onError instead of throwing", async () => {
    const clock = createFakeClock();
    const signal = createStopSignal();
    const errors: unknown[] = [];
    let calls = 0;

    const loop = runPollingLoop(
      async () => {
        calls++;
        if (calls === 2) {
          signal.stop();
          return;
        }
        throw new Error("boom");
      },
      { tickMs: 10, signal, clock, onError: (error) => errors.push(error) },
    );

    await runUntilSettled(loop, clock);

    expect(calls).toBe(2);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("boom");
  });

  test("exits immediately when stop() fires mid-sleep, without waiting out tickMs", async () => {
    const clock = createFakeClock();
    const signal = createStopSignal();
    let calls = 0;

    const loop = runPollingLoop(
      async () => {
        calls++;
      },
      { tickMs: 10_000, signal, clock },
    );

    await Promise.resolve();
    await Promise.resolve();
    signal.stop();
    await loop;

    expect(calls).toBe(1);
    expect(clock.now()).toBe(0);
  });
});
