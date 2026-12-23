import { describe, expect, test } from "bun:test";
import { createFakeClock, createFaultBudget } from "../src/index";

describe("createFaultBudget", () => {
  test("degrades until maxFailures is exceeded, then goes fatal", () => {
    const clock = createFakeClock();
    const budget = createFaultBudget({
      maxFailures: 2,
      windowMs: 60_000,
      clock,
    });

    expect(budget.recordFailure()).toBe("degrade");
    expect(budget.recordFailure()).toBe("degrade");
    expect(budget.recordFailure()).toBe("fatal");
  });

  test("a success does not reset the window", async () => {
    const clock = createFakeClock();
    const budget = createFaultBudget({
      maxFailures: 2,
      windowMs: 60_000,
      clock,
    });

    expect(budget.recordFailure()).toBe("degrade");
    expect(budget.recordFailure()).toBe("degrade");
    budget.recordSuccess();
    expect(budget.recordFailure()).toBe("fatal");
  });

  test("failures older than the window expire and let the budget recover", async () => {
    const clock = createFakeClock();
    const budget = createFaultBudget({
      maxFailures: 1,
      windowMs: 1_000,
      clock,
    });

    expect(budget.recordFailure()).toBe("degrade");
    expect(budget.recordFailure()).toBe("fatal");

    await clock.advance(2_000);

    expect(budget.recordFailure()).toBe("degrade");
  });
});
