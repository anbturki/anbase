import { describe, expect, test } from "bun:test";
import {
  createFakeClock,
  createFakeSupervisorLogger,
  createFaultBudget,
  createStopSignal,
  type SupervisedSubsystem,
  superviseSubsystem,
} from "../src/index";
import { runUntilSettled } from "./helpers";

describe("superviseSubsystem", () => {
  test("retries a subsystem that fails twice, then lets it stop cleanly", async () => {
    const clock = createFakeClock();
    const logger = createFakeSupervisorLogger();
    const faultBudget = createFaultBudget({
      maxFailures: 10,
      windowMs: 60_000,
      clock,
    });
    const signal = createStopSignal();
    let calls = 0;
    const subsystem: SupervisedSubsystem = {
      name: "flaky",
      async run(runSignal) {
        calls++;
        if (calls <= 2) throw new Error(`boom ${calls}`);
        runSignal.stop();
      },
    };

    const result = superviseSubsystem(subsystem, {
      clock,
      logger,
      restartDelayMs: () => 50,
      faultBudget,
      signal,
    });

    await runUntilSettled(result, clock);

    expect(calls).toBe(3);
    expect(signal.stopped).toBe(true);
    expect(logger.entries.filter((e) => e.level === "error")).toHaveLength(2);
  });

  test("gives up once the fault budget goes fatal, without rethrowing", async () => {
    const clock = createFakeClock();
    const logger = createFakeSupervisorLogger();
    const faultBudget = createFaultBudget({
      maxFailures: 1,
      windowMs: 60_000,
      clock,
    });
    const signal = createStopSignal();
    let calls = 0;
    const subsystem: SupervisedSubsystem = {
      name: "always-broken",
      async run() {
        calls++;
        throw new Error(`boom ${calls}`);
      },
    };

    const result = superviseSubsystem(subsystem, {
      clock,
      logger,
      restartDelayMs: () => 10,
      faultBudget,
      signal,
    });

    await runUntilSettled(result, clock);

    expect(calls).toBe(2);
    expect(signal.stopped).toBe(false);
    expect(logger.entries.some((e) => e.message.includes("giving up"))).toBe(
      true,
    );
  });

  test("a clean return without a stop request counts as a failure", async () => {
    const clock = createFakeClock();
    const logger = createFakeSupervisorLogger();
    const faultBudget = createFaultBudget({
      maxFailures: 10,
      windowMs: 60_000,
      clock,
    });
    const signal = createStopSignal();
    let calls = 0;
    const subsystem: SupervisedSubsystem = {
      name: "gives-up-early",
      async run(runSignal) {
        calls++;
        if (calls === 2) runSignal.stop();
      },
    };

    const result = superviseSubsystem(subsystem, {
      clock,
      logger,
      restartDelayMs: () => 5,
      faultBudget,
      signal,
    });

    await runUntilSettled(result, clock);

    expect(calls).toBe(2);
    expect(signal.stopped).toBe(true);
    expect(logger.entries.filter((e) => e.level === "error")).toHaveLength(1);
  });
});
