import { describe, expect, test } from "bun:test";
import { fail, ok } from "../src/result";

describe("ok", () => {
  test("wraps the payload as JSON text content", () => {
    const result = ok({ id: "abc" });
    expect(result.isError).toBeUndefined();
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ id: "abc" }, null, 2) },
    ]);
  });
});

describe("fail", () => {
  test("wraps the message as an error result", () => {
    const result = fail("not found");
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ error: "not found" }, null, 2) },
    ]);
  });
});
