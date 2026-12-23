import { describe, expect, test } from "bun:test";
import { CliError } from "../src/contract/cli-error";
import {
  assertJsonOnly,
  PAGE_LIMITS,
  pageOf,
  parseFields,
  parseLimit,
  project,
} from "../src/contract/select";

const FIELDS = ["id", "name", "version"] as const;
const SCOPE = "test.items";

function refusal(run: () => unknown): CliError {
  try {
    run();
  } catch (err) {
    if (err instanceof CliError) return err;
    throw err;
  }
  throw new Error("expected a refusal");
}

describe("parseFields", () => {
  test("keeps every field when not given", () => {
    expect(parseFields(undefined, FIELDS)).toBeUndefined();
  });

  test("keeps the named fields in table order, plus the ones always kept", () => {
    expect(parseFields("version, name", FIELDS, ["id"])).toEqual([
      "id",
      "name",
      "version",
    ]);
  });

  test("refuses an unknown field, listing the valid ones with a suggestion", () => {
    const error = refusal(() => parseFields("id,nmae", FIELDS));
    expect(error.code).toBe("INVALID_FLAG_VALUE");
    expect(error.exit).toBe(2);
    expect(error.param).toBe("--fields");
    expect(error.message).toBe(
      "--fields takes a comma-separated list of: id, name, version; unknown: nmae.",
    );
    expect(error.suggestion).toBe("name");
  });

  test("refuses a list naming nothing", () => {
    expect(refusal(() => parseFields(" , ", FIELDS)).code).toBe(
      "INVALID_FLAG_VALUE",
    );
  });
});

test("project keeps only the named keys", () => {
  expect(
    project({ id: "a", name: "b", version: "1" }, ["id", "version"]),
  ).toEqual({ id: "a", version: "1" });
});

describe("parseLimit", () => {
  test("defaults, and takes whole numbers in range", () => {
    expect(parseLimit(undefined)).toBe(PAGE_LIMITS.default);
    expect(parseLimit("1")).toBe(1);
    expect(parseLimit(String(PAGE_LIMITS.max))).toBe(PAGE_LIMITS.max);
  });

  test.each(["0", "-1", "2.5", "1e2", "abc", String(PAGE_LIMITS.max + 1)])(
    "refuses %s",
    (raw) => {
      const error = refusal(() => parseLimit(raw));
      expect(error.code).toBe("INVALID_FLAG_VALUE");
      expect(error.param).toBe("--limit");
    },
  );
});

describe("pageOf", () => {
  const items = ["a", "b", "c", "d", "e"];

  test("one page holds everything under the limit, with no cursor", () => {
    expect(pageOf(items, { limit: 10, scope: SCOPE })).toEqual({
      items,
      nextCursor: undefined,
      truncated: false,
      total: 5,
    });
  });

  test("the cursors walk every item once, in order", () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = pageOf(items, { limit: 2, cursor, scope: SCOPE });
      seen.push(...page.items);
      expect(page.truncated).toBe(page.nextCursor !== undefined);
      cursor = page.nextCursor;
      pages++;
    } while (cursor !== undefined);
    expect(seen).toEqual(items);
    expect(pages).toBe(3);
  });

  test("the cursor is opaque base64url", () => {
    const { nextCursor } = pageOf(items, { limit: 2, scope: SCOPE });
    expect(nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  test("refuses a cursor that is garbage, tampered, another list's, or past the end", () => {
    const { nextCursor = "" } = pageOf(items, { limit: 2, scope: SCOPE });
    const otherScope = pageOf(items, { limit: 2, scope: "other" }).nextCursor;
    const pastEnd = pageOf(["x", "y", "z", "w", "v", "u", "t"], {
      limit: 6,
      scope: SCOPE,
    }).nextCursor;
    for (const cursor of [
      "!!!",
      `${nextCursor}x`,
      otherScope,
      pastEnd,
      Buffer.from(`${SCOPE}:-1`).toString("base64url"),
    ]) {
      const error = refusal(() =>
        pageOf(items, { limit: 2, cursor, scope: SCOPE }),
      );
      expect(error.code).toBe("INVALID_FLAG_VALUE");
      expect(error.param).toBe("--cursor");
    }
  });
});

describe("assertJsonOnly", () => {
  test("passes under --json, or when no shaping flag is given", () => {
    expect(() => assertJsonOnly(true, { fields: "id" })).not.toThrow();
    expect(() => assertJsonOnly(false, { fields: undefined })).not.toThrow();
  });

  test("refuses a shaping flag without --json, naming each one", () => {
    const error = refusal(() =>
      assertJsonOnly(false, { fields: "id", limit: undefined, cursor: "x" }),
    );
    expect(error.code).toBe("INVALID_FLAG_VALUE");
    expect(error.param).toBe("--fields");
    expect(error.message).toBe(
      "These flags only shape the --json result: --fields, --cursor. Add --json, or leave them out.",
    );
  });
});
