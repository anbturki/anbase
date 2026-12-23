import { describe, expect, test } from "bun:test";
import {
  createFakeClock,
  createFakeSupervisorLogger,
  createFaultBudget,
  createWorkerSupervisor,
  type SupervisedSubsystem,
} from "../src/index";
import { runUntilSettled } from "./helpers";

describe("createWorkerSupervisor", () => {
  test("stop() requests every subsystem to stop and awaits all runs settling", async () => {
    const clock = createFakeClock();
    const logger = createFakeSupervisorLogger();

    const wellBehaved: SupervisedSubsystem = {
      name: "well-behaved",
      async run(signal) {
        await new Promise<void>((resolve) => signal.onStop(resolve));
      },
    };

    let flakyCalls = 0;
    const flaky: SupervisedSubsystem = {
      name: "flaky",
      async run() {
        flakyCalls++;
        throw new Error(`boom ${flakyCalls}`);
      },
    };

    const supervisor = createWorkerSupervisor([wellBehaved, flaky], {
      clock,
      logger,
      restartDelayMs: () => 100,
      faultBudget: () =>
        createFaultBudget({ maxFailures: 1000, windowMs: 60_000, clock }),
    });

    supervisor.start();
    await runUntilSettled(supervisor.stop(), clock);

    expect(flakyCalls).toBeGreaterThan(0);
  });

  test("applies a default restart delay and fault budget when none is given", async () => {
    const clock = createFakeClock();
    const logger = createFakeSupervisorLogger();
    let calls = 0;
    let doneResolve = () => {};
    const done = new Promise<void>((resolve) => {
      doneResolve = resolve;
    });
    const subsystem: SupervisedSubsystem = {
      name: "s1",
      async run(signal) {
        calls++;
        if (calls === 1) throw new Error("boom");
        signal.stop();
        doneResolve();
      },
    };

    const supervisor = createWorkerSupervisor([subsystem], { clock, logger });
    supervisor.start();

    await runUntilSettled(done, clock);
    expect(calls).toBe(2);

    await runUntilSettled(supervisor.stop(), clock);
  });
});
