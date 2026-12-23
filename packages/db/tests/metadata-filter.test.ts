import { describe, expect, test } from "bun:test";
import { jsonb, PgDialect, pgTable, text } from "drizzle-orm/pg-core";
import { metadataContains } from "../src/index";

const dialect = new PgDialect();

const sample = pgTable("sample", {
  id: text("id").primaryKey(),
  metadata: jsonb("metadata").notNull(),
});

describe("metadataContains", () => {
  test("compiles to a jsonb containment predicate", () => {
    const query = dialect.sqlToQuery(
      metadataContains(sample.metadata, { plan: "pro" }),
    );
    expect(query.sql).toContain("@>");
    expect(query.sql).toContain("::jsonb");
    expect(query.params).toEqual(['{"plan":"pro"}']);
  });

  test("binds the filter as a parameter, never inline SQL", () => {
    const hostile = { key: "'); DROP TABLE sample; --" };
    const query = dialect.sqlToQuery(
      metadataContains(sample.metadata, hostile),
    );
    expect(query.sql.toLowerCase()).not.toContain("drop table");
    expect(query.sql).toContain("$1");
    expect(query.params).toEqual([JSON.stringify(hostile)]);
  });
});
