import { describe, expect, test } from "bun:test";
import { hasSqlState, isUniqueViolation } from "../src/index";

function errorWithCode(code: string): Error {
  const err = new Error("boom") as Error & { code: string };
  err.code = code;
  return err;
}

describe("hasSqlState", () => {
  test("matches a code on the error itself", () => {
    expect(hasSqlState(errorWithCode("23505"), "23505")).toBe(true);
  });

  test("walks the .cause chain to find a wrapped code", () => {
    const wrapper = new Error("query failed", {
      cause: errorWithCode("23505"),
    });
    expect(hasSqlState(wrapper, "23505")).toBe(true);
  });

  test("does not match a different code", () => {
    expect(hasSqlState(errorWithCode("23503"), "23505")).toBe(false);
  });

  test("returns false for a non-Error value", () => {
    expect(hasSqlState("not an error", "23505")).toBe(false);
    expect(hasSqlState(undefined, "23505")).toBe(false);
  });

  test("stops at the end of the chain without a match", () => {
    const wrapper = new Error("query failed", { cause: new Error("inner") });
    expect(hasSqlState(wrapper, "23505")).toBe(false);
  });

  test("does not loop forever on a cyclic .cause chain", () => {
    const cyclic = new Error("x");
    cyclic.cause = cyclic;
    expect(hasSqlState(cyclic, "23505")).toBe(false);
  });

  test("still matches a code three levels down, within the depth cap", () => {
    const level3 = errorWithCode("23505");
    const level2 = new Error("b", { cause: level3 });
    const level1 = new Error("a", { cause: level2 });
    expect(hasSqlState(level1, "23505")).toBe(true);
  });
});

describe("isUniqueViolation", () => {
  test("recognises SQLSTATE 23505 wrapped one level down", () => {
    const wrapper = new Error("query failed", {
      cause: errorWithCode("23505"),
    });
    expect(isUniqueViolation(wrapper)).toBe(true);
  });

  test("rejects an unrelated SQLSTATE", () => {
    expect(isUniqueViolation(errorWithCode("42601"))).toBe(false);
  });
});
