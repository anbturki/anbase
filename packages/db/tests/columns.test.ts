import { describe, expect, test } from "bun:test";
import { getTableColumns } from "drizzle-orm";
import { pgTable } from "drizzle-orm/pg-core";
import { primaryId, softDelete, timestamps } from "../src/columns";

const probe = pgTable("probe", {
  id: primaryId(),
  ...timestamps,
  ...softDelete,
});

const columns = getTableColumns(probe);

describe("timestamp columns declare millisecond precision", () => {
  // Postgres defaults a bare `timestamp` to microseconds, but `mode: "date"`
  // maps it through `new Date(...)`, which cannot hold them. The unreadable
  // digits are not merely wasted: fed back as a keyset cursor boundary they
  // drop rows, because `= boundary` misses on the truncated microseconds and
  // `< boundary` excludes the row. Declaring 3 makes what is stored exactly
  // what can be read back.
  test.each(["createdAt", "updatedAt", "deletedAt"])(
    "%s is timestamp(3)",
    (name) => {
      expect(columns[name]?.getSQLType()).toBe("timestamp (3) with time zone");
    },
  );
});
