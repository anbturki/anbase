import { describe, expect, test } from "bun:test";
import { fetchKeysetPage } from "../src/index";

describe("fetchKeysetPage", () => {
  test("reports no more when the fetch returns at or under the limit", async () => {
    const page = await fetchKeysetPage(
      async (limit) => ["a", "b"].slice(0, limit),
      2,
      (item) => item,
    );
    expect(page.items).toEqual(["a", "b"]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  test("slices off the lookahead row and reports more", async () => {
    const rows = ["a", "b", "c"];
    const page = await fetchKeysetPage(
      async (limit) => rows.slice(0, limit),
      2,
      (item) => item,
    );
    expect(page.items).toEqual(["a", "b"]);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("b");
  });

  test("asks fetchPage for one more than the requested limit", async () => {
    let requestedLimit: number | undefined;
    await fetchKeysetPage(
      async (limit) => {
        requestedLimit = limit;
        return [];
      },
      10,
      (item: never) => item,
    );
    expect(requestedLimit).toBe(11);
  });

  test("an empty result is not more", async () => {
    const page = await fetchKeysetPage(
      async () => [],
      5,
      (item: never) => item,
    );
    expect(page.items).toEqual([]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});
