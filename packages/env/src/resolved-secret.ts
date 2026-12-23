import type { z } from "zod";

const UNRESOLVED_SECRET_REFERENCE = /^\$\{.*\}$/;

/** Rejects `${...}`-style references a secrets manager leaves unresolved when a secret is deleted or renamed. */
export function resolvedSecret<Schema extends z.ZodString>(
  schema: Schema,
): Schema {
  return schema.refine(
    (value) => !UNRESOLVED_SECRET_REFERENCE.test(value.trim()),
    "looks like an unresolved secret-manager reference rather than a resolved value",
  );
}
