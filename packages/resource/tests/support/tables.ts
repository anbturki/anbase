import { primaryId, softDelete, timestamps } from "@anbase/db";
import {
  boolean,
  index,
  integer,
  pgSchema,
  pgTable,
  text,
} from "drizzle-orm/pg-core";

const NOTE_COLUMNS = {
  id: primaryId(),
  accountId: text("account_id").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  pinned: boolean("pinned").notNull().default(false),
  slug: text("slug").unique(),
  ...timestamps,
  ...softDelete,
};

/** A scoped, soft-deleted table, as the generator writes one. */
export const notes = pgTable("notes", NOTE_COLUMNS, (table) => [
  index("notes_account_id_created_at_idx").on(
    table.accountId,
    table.createdAt,
    table.id,
  ),
]);

/** The same table in a schema of its own, for a test run against a real database. */
export function notesIn(schema: string) {
  return pgSchema(schema).table("notes", NOTE_COLUMNS);
}

/** An unscoped table with no timestamps, listed by id alone. */
export function countersIn(schema: string) {
  return pgSchema(schema).table("counters", {
    id: primaryId(),
    label: text("label").notNull(),
    total: integer("total").notNull().default(0),
  });
}

export const NOTE_MANAGED = {
  id: true,
  accountId: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;
