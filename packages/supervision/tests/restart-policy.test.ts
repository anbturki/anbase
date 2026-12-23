import { describe, expect, test } from "bun:test";
import { exponentialBackoff } from "../src/index";

describe("exponentialBackoff", () => {
  test("grows by the given factor starting at attempt 0", () => {
    const delayFor = exponentialBackoff({ baseMs: 100, maxMs: 10_000 });
    expect(delayFor(0)).toBe(100);
    expect(delayFor(1)).toBe(200);
    expect(delayFor(2)).toBe(400);
    expect(delayFor(3)).toBe(800);
  });

  test("clamps to maxMs", () => {
    const delayFor = exponentialBackoff({ baseMs: 100, maxMs: 500 });
    expect(delayFor(0)).toBe(100);
    expect(delayFor(1)).toBe(200);
    expect(delayFor(2)).toBe(400);
    expect(delayFor(3)).toBe(500);
    expect(delayFor(10)).toBe(500);
  });

  test("honors a custom factor", () => {
    const delayFor = exponentialBackoff({
      baseMs: 10,
      maxMs: 10_000,
      factor: 3,
    });
    expect(delayFor(0)).toBe(10);
    expect(delayFor(1)).toBe(30);
    expect(delayFor(2)).toBe(90);
  });
});
