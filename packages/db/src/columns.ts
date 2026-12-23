import { timestamp, uuid } from "drizzle-orm/pg-core";

export function primaryId() {
  return uuid("id").primaryKey().defaultRandom();
}

/**
 * Postgres defaults a bare `timestamp` to microseconds, but `mode: "date"`
 * reads it back through `new Date(...)`, which cannot hold them. Those
 * unreadable digits are what make a keyset cursor lossy: the truncated
 * boundary matches neither `= boundary` nor `< boundary`, so the row is
 * skipped. Declaring 3 makes what is stored exactly what can be read.
 */
const MILLISECOND_PRECISION = 3;

/** Spread into every table so row age is always answerable without a join. */
export const timestamps = {
  createdAt: timestamp("created_at", {
    withTimezone: true,
    mode: "date",
    precision: MILLISECOND_PRECISION,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
    mode: "date",
    precision: MILLISECOND_PRECISION,
  })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const softDelete = {
  deletedAt: timestamp("deleted_at", {
    withTimezone: true,
    mode: "date",
    precision: MILLISECOND_PRECISION,
  }),
};
