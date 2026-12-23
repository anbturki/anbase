import { describe, expect, test } from "bun:test";
import { edenTreatyUnwrapAdapter } from "../src/adapters/eden-treaty";
import { ApiError } from "../src/response-unwrap-port";

describe("edenTreatyUnwrapAdapter", () => {
  test("returns data when error is null", () => {
    const port = edenTreatyUnwrapAdapter();

    const result = port.unwrap<{ id: string }>({
      data: { id: "user-1" },
      error: null,
    });

    expect(result).toEqual({ id: "user-1" });
  });

  test("throws ApiError carrying status and a string error value", () => {
    const port = edenTreatyUnwrapAdapter();

    let caught: unknown;
    try {
      port.unwrap({
        data: null,
        error: { status: 404, value: "Not found" },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    expect(apiError.message).toBe("Not found");
    expect(apiError.status).toBe(404);
  });

  test("extracts a message field from an object error value", () => {
    const port = edenTreatyUnwrapAdapter();

    let caught: unknown;
    try {
      port.unwrap({
        data: null,
        error: { status: 422, value: { message: "Validation failed" } },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).message).toBe("Validation failed");
    expect((caught as ApiError).status).toBe(422);
  });

  test("falls back to a generic message for an unrecognized error value", () => {
    const port = edenTreatyUnwrapAdapter();

    let caught: unknown;
    try {
      port.unwrap({ data: null, error: { status: 500, value: 42 } });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).message).toBe("The request failed.");
  });
});
