import { describe, expect, test } from "bun:test";

const FIXTURE = new URL("./fixtures/flush-delivery.ts", import.meta.url)
  .pathname;

type DeliveryReport = {
  beforeFlush: string[];
  afterFlush: string[];
  afterImmediateFlush: string[];
  unavailableAttempts: number;
  unavailableFlushRejected: boolean;
};

// A subprocess, because the test preload's happy-dom replaces AbortSignal, and
// posthog-node's native fetch refuses happy-dom's signal.
async function runDelivery(): Promise<DeliveryReport> {
  const child = Bun.spawn([process.execPath, "run", FIXTURE], {
    stdout: "pipe",
    stderr: "inherit",
  });
  const output = await new Response(child.stdout).text();
  expect(await child.exited).toBe(0);
  return JSON.parse(output) as DeliveryReport;
}

describe("posthog adapter flush, against a real posthog-node client", () => {
  test("sends what batching holds, waits for a capture in progress, retries as configured", async () => {
    const report = await runDelivery();

    expect(report).toEqual({
      beforeFlush: [],
      afterFlush: ["held"],
      afterImmediateFlush: ["held", "late"],
      unavailableAttempts: 2,
      unavailableFlushRejected: true,
    });
  });
});
