import { describe, expect, test } from "bun:test";
import { plainCursorCodec } from "../src/drizzle";
import { createResourceSchemas } from "../src/zod";
import { NOTE_MANAGED, notes } from "./support/tables";

const schemas = createResourceSchemas(notes, { managed: NOTE_MANAGED });

describe("createResourceSchemas", () => {
  test("create needs the required columns and strips managed and unknown keys", () => {
    const parsed = schemas.create.parse({
      title: "a",
      accountId: "someone-else",
      id: "00000000-0000-4000-8000-000000000000",
      createdAt: "2020-01-01T00:00:00.000Z",
      extra: true,
    });
    expect(parsed).toEqual({ title: "a" });
    expect(schemas.create.safeParse({ body: "no title" }).success).toBe(false);
  });

  test("update makes every column optional and keeps nulls for nullable ones", () => {
    expect(schemas.update.parse({})).toEqual({});
    expect(schemas.update.parse({ body: null, pinned: true })).toEqual({
      body: null,
      pinned: true,
    });
    expect(schemas.update.safeParse({ title: null }).success).toBe(false);
  });

  test("both are Standard Schemas, which the routes validate with", async () => {
    const result = await schemas.create["~standard"].validate({ title: "a" });
    expect(result).toEqual({ value: { title: "a" } });
  });
});

describe("plainCursorCodec", () => {
  test("round-trips a sort value and id, unicode included", () => {
    const cursor = { sortValue: "2026-01-01T00:00:00.000Z", id: "ü-1" };
    expect(
      plainCursorCodec.decode(plainCursorCodec.encode(cursor), String),
    ).toEqual(cursor);
  });

  test("anything it did not write decodes to null", () => {
    for (const raw of ["", "%%%", btoa("[]"), btoa('{"s":1}')]) {
      expect(plainCursorCodec.decode(raw, String)).toBeNull();
    }
  });
});
