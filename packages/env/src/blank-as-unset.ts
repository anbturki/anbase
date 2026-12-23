import { z } from "zod";

/**
 * A committed `.env.example` often ships `FOO=`, which sets `process.env.FOO`
 * to `""` rather than leaving it undefined - `schema.optional()` alone still
 * runs the format check against that empty string and fails boot on a
 * deliberately blank key. Treats `""` the same as absent.
 */
export function blankAsUnset<Schema extends z.ZodType>(schema: Schema) {
  return z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );
}
