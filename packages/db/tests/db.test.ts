import { describe, expect, test } from "bun:test";
import { pgTable, text } from "drizzle-orm/pg-core";
import {
  clampPageSize,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  primaryId,
  timestamps,
} from "../src/index";

const sample = pgTable("sample", {
  id: primaryId(),
  label: text("label").notNull(),
  ...timestamps,
});

describe("column helpers", () => {
  test("the table carries the shared columns under snake_case names", () => {
    expect(sample.id.name).toBe("id");
    expect(sample.createdAt.name).toBe("created_at");
    expect(sample.updatedAt.name).toBe("updated_at");
  });

  test("the timestamps are not null", () => {
    expect(sample.createdAt.notNull).toBe(true);
    expect(sample.updatedAt.notNull).toBe(true);
  });
});

describe("clampPageSize", () => {
  test("defaults when absent or nonsensical", () => {
    expect(clampPageSize(undefined)).toBe(DEFAULT_PAGE_SIZE);
    expect(clampPageSize(0)).toBe(DEFAULT_PAGE_SIZE);
    expect(clampPageSize(Number.NaN)).toBe(DEFAULT_PAGE_SIZE);
  });

  test("caps an oversized request", () => {
    expect(clampPageSize(5000)).toBe(MAX_PAGE_SIZE);
  });

  test("honours a sane request", () => {
    expect(clampPageSize(10)).toBe(10);
  });
});
