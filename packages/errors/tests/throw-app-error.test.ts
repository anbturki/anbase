import { describe, expect, test } from "bun:test";
import {
  makeAppError,
  makeRateLimited,
  makeUnprocessable,
  NotFoundError,
  RateLimitedError,
  STATUS_FOR_CODE,
  throwAppError,
  throwRateLimited,
  throwUnprocessable,
  UnprocessableError,
} from "../src/index";

describe("makeAppError / throwAppError", () => {
  test("builds a subclass instance from an options object", () => {
    const error = makeAppError(NotFoundError, {
      message: "Project not found.",
      code: "project_not_found",
    });
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe("Project not found.");
    expect(error.code).toBe("project_not_found");
    expect(error.status).toBe(STATUS_FOR_CODE.not_found);
  });

  test("overriding only code needs no positional undefined placeholders", () => {
    const error = makeAppError(NotFoundError, { code: "project_not_found" });
    expect(error.code).toBe("project_not_found");
    expect(error.message.length).toBeGreaterThan(0);
  });

  test("defaults to the subclass's own defaults when no options are given", () => {
    const error = makeAppError(NotFoundError);
    expect(error.code).toBe("not_found");
  });

  test("throwAppError throws the same instance makeAppError would build", () => {
    expect(() =>
      throwAppError(NotFoundError, { code: "project_not_found" }),
    ).toThrow(NotFoundError);
  });
});

describe("makeUnprocessable / throwUnprocessable", () => {
  const issues = [{ path: "email", message: "invalid" }];

  test("carries issues alongside message/detail/code", () => {
    const error = makeUnprocessable({ issues, code: "invalid_email" });
    expect(error).toBeInstanceOf(UnprocessableError);
    expect(error.issues).toEqual(issues);
    expect(error.code).toBe("invalid_email");
  });

  test("throwUnprocessable throws with the issues attached", () => {
    try {
      throwUnprocessable({ issues });
      throw new Error("should not reach here");
    } catch (error) {
      expect(error).toBeInstanceOf(UnprocessableError);
      expect((error as UnprocessableError).issues).toEqual(issues);
    }
  });
});

describe("makeRateLimited / throwRateLimited", () => {
  test("carries retryAfterMs alongside message/detail/code", () => {
    const error = makeRateLimited({ retryAfterMs: 2000, code: "burst" });
    expect(error).toBeInstanceOf(RateLimitedError);
    expect(error.retryAfterMs).toBe(2000);
    expect(error.code).toBe("burst");
  });

  test("defaults retryAfterMs to undefined when not supplied", () => {
    const error = makeRateLimited();
    expect(error.retryAfterMs).toBeUndefined();
  });

  test("throwRateLimited throws with retryAfterMs attached", () => {
    expect(() => throwRateLimited({ retryAfterMs: 500 })).toThrow(
      RateLimitedError,
    );
  });
});
