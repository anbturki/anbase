import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { resolvedSecret } from "../src/index";

const schema = resolvedSecret(z.string());
const UNRESOLVED_REFERENCE = `\${DATABASE_URL}`;

describe("resolvedSecret", () => {
  test("accepts a normal resolved value", () => {
    expect(schema.safeParse("sk_live_abc123").success).toBe(true);
  });

  test("accepts a value merely containing a dollar sign", () => {
    expect(schema.safeParse("pass$word").success).toBe(true);
  });

  test("rejects an unresolved secret-manager reference", () => {
    expect(schema.safeParse(UNRESOLVED_REFERENCE).success).toBe(false);
  });

  test("rejects an unresolved reference padded with whitespace", () => {
    expect(schema.safeParse(`  ${UNRESOLVED_REFERENCE}  `).success).toBe(false);
  });

  test("error message never echoes the raw value", () => {
    const result = schema.safeParse(UNRESOLVED_REFERENCE);
    if (result.success) throw new Error("expected validation to fail");
    const message = result.error.issues[0]?.message ?? "";
    expect(message).not.toContain(UNRESOLVED_REFERENCE);
  });
});
