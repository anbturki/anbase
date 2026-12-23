import { describe, expect, test } from "bun:test";
import { BadRequestError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { INTERNAL_FAILURE_CODE } from "../src/result";
import { runGuarded } from "../src/run-guarded";

function capturingLogger() {
  const lines: string[] = [];
  const logger = createLogger({
    name: "test",
    destination: { write: (chunk: string) => lines.push(chunk) },
  });
  return { logger, lines };
}

describe("runGuarded", () => {
  test("returns ok() when authorize and produce both succeed", async () => {
    const { logger } = capturingLogger();
    const result = await runGuarded(
      () => {},
      () => ({ id: "abc" }),
      logger,
    );
    expect(result.isError).toBeUndefined();
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ id: "abc" }, null, 2) },
    ]);
  });

  test("calls authorize before produce, and never calls produce if authorize throws", async () => {
    const { logger } = capturingLogger();
    const calls: string[] = [];
    const result = await runGuarded(
      () => {
        calls.push("authorize");
        throw new BadRequestError("bad input");
      },
      () => {
        calls.push("produce");
        return { id: "abc" };
      },
      logger,
    );
    expect(calls).toEqual(["authorize"]);
    expect(result.isError).toBe(true);
  });

  test("surfaces an AppError with status below 500 with its own message", async () => {
    const { logger } = capturingLogger();
    const result = await runGuarded(
      () => {},
      () => {
        throw new BadRequestError("missing field: name");
      },
      logger,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: "text",
        text: JSON.stringify(
          { error: "missing field: name", code: "bad_request" },
          null,
          2,
        ),
      },
    ]);
  });

  test("masks a generic Error's message and logs it instead", async () => {
    const { logger, lines } = capturingLogger();
    const result = await runGuarded(
      () => {},
      () => {
        throw new Error("connection refused at 10.0.0.1:5432");
      },
      logger,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: "text",
        text: JSON.stringify(
          {
            error: "The operation could not be completed.",
            code: INTERNAL_FAILURE_CODE,
          },
          null,
          2,
        ),
      },
    ]);
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as { msg: string };
    expect(entry.msg).toBe("mcp tool failed");
  });
});
