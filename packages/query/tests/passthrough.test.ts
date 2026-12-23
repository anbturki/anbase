import { describe, expect, test } from "bun:test";
import { passthroughUnwrapAdapter } from "../src/adapters/passthrough";

describe("passthroughUnwrapAdapter", () => {
  test("returns the response unchanged", () => {
    const port = passthroughUnwrapAdapter();

    const result = port.unwrap<{ id: string }>({ id: "user-1" });

    expect(result).toEqual({ id: "user-1" });
  });

  test("passes through primitive responses too", () => {
    const port = passthroughUnwrapAdapter();

    expect(port.unwrap<number>(42)).toBe(42);
  });
});
