import { describe, expect, test } from "bun:test";
import { createFakeClock, createFakeSupervisorLogger } from "../src/index";

describe("createFakeClock", () => {
  test("sleep resolves only once advance reaches the requested delay", async () => {
    const clock = createFakeClock();
    let resolved = false;
    const sleeping = clock.sleep(100).then(() => {
      resolved = true;
    });

    await clock.advance(50);
    expect(resolved).toBe(false);

    await clock.advance(50);
    await sleeping;
    expect(resolved).toBe(true);
  });

  test("advance resolves multiple pending sleeps in time order", async () => {
    const clock = createFakeClock();
    const order: number[] = [];
    const a = clock.sleep(30).then(() => order.push(1));
    const b = clock.sleep(10).then(() => order.push(2));
    const c = clock.sleep(20).then(() => order.push(3));

    await clock.advance(30);
    await Promise.all([a, b, c]);

    expect(order).toEqual([2, 3, 1]);
  });

  test("now() reflects the accumulated advance", async () => {
    const clock = createFakeClock();
    expect(clock.now()).toBe(0);
    await clock.advance(40);
    expect(clock.now()).toBe(40);
  });
});

describe("createFakeSupervisorLogger", () => {
  test("captures level, fields and message for each call", () => {
    const logger = createFakeSupervisorLogger();
    logger.info({ a: 1 }, "started");
    logger.warn({ b: 2 }, "degraded");
    logger.error({ c: 3 }, "failed");

    expect(logger.entries).toEqual([
      { level: "info", fields: { a: 1 }, message: "started" },
      { level: "warn", fields: { b: 2 }, message: "degraded" },
      { level: "error", fields: { c: 3 }, message: "failed" },
    ]);
  });
});
