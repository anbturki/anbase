import { describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import { refuseIfDatabaseBehind } from "../src/index";

function capturingLogger() {
  const lines: string[] = [];
  const logger = createLogger({
    name: "t",
    destination: { write: (chunk: string) => lines.push(chunk) },
  });
  return { logger, lines };
}

function lastEntry(lines: string[]): Record<string, unknown> {
  return JSON.parse(lines.at(-1) ?? "{}") as Record<string, unknown>;
}

describe("refuseIfDatabaseBehind", () => {
  test("does nothing when there are no pending migrations", async () => {
    const { logger, lines } = capturingLogger();
    let exitCode: number | undefined;
    await refuseIfDatabaseBehind({
      pending: async () => 0,
      logger,
      exit: (code) => {
        exitCode = code;
      },
    });
    expect(lines).toHaveLength(0);
    expect(exitCode).toBeUndefined();
  });

  test("logs an error and exits(1) when migrations are pending", async () => {
    const { logger, lines } = capturingLogger();
    let exitCode: number | undefined;
    await refuseIfDatabaseBehind({
      pending: async () => 3,
      logger,
      exit: (code) => {
        exitCode = code;
      },
    });
    expect(exitCode).toBe(1);
    const entry = lastEntry(lines);
    expect(entry.level).toBe(50);
    expect(entry.pendingCount).toBe(3);
  });

  test("returns after calling exit rather than assuming it terminates", async () => {
    const { logger } = capturingLogger();
    const calls: number[] = [];
    await expect(
      refuseIfDatabaseBehind({
        pending: async () => 1,
        logger,
        exit: (code) => {
          calls.push(code);
        },
      }),
    ).resolves.toBeUndefined();
    expect(calls).toEqual([1]);
  });

  test("logs a warning and does not exit when the database is unreachable", async () => {
    const { logger, lines } = capturingLogger();
    let exitCalled = false;
    await refuseIfDatabaseBehind({
      pending: async () => {
        throw new Error("connection refused");
      },
      logger,
      exit: () => {
        exitCalled = true;
      },
    });
    expect(exitCalled).toBe(false);
    const entry = lastEntry(lines);
    expect(entry.level).toBe(40);
  });
});
