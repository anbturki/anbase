import { describe, expect, test } from "bun:test";
import { PgDialect, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { keysetOrderBy, keysetSeek } from "../src/index";

const dialect = new PgDialect();

const events = pgTable("events", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull(),
});

describe("keysetSeek", () => {
  test("compiles to a row-value comparison, never the OR-expanded form", () => {
    const query = dialect.sqlToQuery(
      keysetSeek(
        events.createdAt,
        events.id,
        { sortValue: "2026-01-01T00:00:00.000Z", id: "row_1" },
        "asc",
      ),
    );
    expect(query.sql).toContain("(");
    expect(query.sql.toLowerCase()).not.toContain(" or ");
    expect(query.sql).toContain(">");
  });

  test("uses > for ascending and < for descending", () => {
    const cursor = { sortValue: "2026-01-01T00:00:00.000Z", id: "row_1" };

    const ascending = dialect.sqlToQuery(
      keysetSeek(events.createdAt, events.id, cursor, "asc"),
    );
    expect(ascending.sql).toContain(">");
    expect(ascending.sql).not.toContain("<");

    const descending = dialect.sqlToQuery(
      keysetSeek(events.createdAt, events.id, cursor, "desc"),
    );
    expect(descending.sql).toContain("<");
    expect(descending.sql).not.toContain(">");
  });

  test("binds the cursor's values as parameters, never inline SQL", () => {
    const hostile = { sortValue: "'); DROP TABLE events; --", id: "row_1" };
    const query = dialect.sqlToQuery(
      keysetSeek(events.createdAt, events.id, hostile, "asc"),
    );
    expect(query.sql.toLowerCase()).not.toContain("drop table");
    expect(query.params).toContain(hostile.sortValue);
    expect(query.params).toContain(hostile.id);
  });
});

describe("keysetOrderBy", () => {
  test("orders both columns ascending", () => {
    const [sortOrder, idOrder] = keysetOrderBy(
      events.createdAt,
      events.id,
      "asc",
    );
    expect(dialect.sqlToQuery(sortOrder).sql).toContain("asc");
    expect(dialect.sqlToQuery(idOrder).sql).toContain("asc");
  });

  test("orders both columns descending", () => {
    const [sortOrder, idOrder] = keysetOrderBy(
      events.createdAt,
      events.id,
      "desc",
    );
    expect(dialect.sqlToQuery(sortOrder).sql).toContain("desc");
    expect(dialect.sqlToQuery(idOrder).sql).toContain("desc");
  });
});
