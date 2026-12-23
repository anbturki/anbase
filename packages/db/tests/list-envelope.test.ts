import { describe, expect, test } from "bun:test";
import { toListEnvelope } from "../src/index";

describe("toListEnvelope", () => {
  test("carries the page's items, hasMore and nextCursor under the list shape", () => {
    expect(
      toListEnvelope({
        items: [1, 2],
        hasMore: true,
        nextCursor: "cursor-2",
      }),
    ).toEqual({
      object: "list",
      data: [1, 2],
      hasMore: true,
      nextCursor: "cursor-2",
    });
  });

  test("a final page carries a null cursor", () => {
    expect(
      toListEnvelope({ items: [1], hasMore: false, nextCursor: null }),
    ).toEqual({
      object: "list",
      data: [1],
      hasMore: false,
      nextCursor: null,
    });
  });
});
