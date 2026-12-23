import { describe, expect, test } from "bun:test";
import { hex64SecretSchema } from "../src/index";

const VALID_HEX64 = "a".repeat(64);

describe("hex64SecretSchema", () => {
  test("accepts 64 lowercase hex characters", () => {
    expect(hex64SecretSchema.safeParse(VALID_HEX64).success).toBe(true);
  });

  test("rejects a value shorter than 64 characters", () => {
    expect(hex64SecretSchema.safeParse("a".repeat(32)).success).toBe(false);
  });

  test("rejects uppercase hex characters", () => {
    expect(hex64SecretSchema.safeParse("A".repeat(64)).success).toBe(false);
  });

  test("rejects a common .env.example placeholder", () => {
    expect(hex64SecretSchema.safeParse("changeme").success).toBe(false);
  });

  test("rejects non-hex characters", () => {
    expect(hex64SecretSchema.safeParse(`${"a".repeat(63)}z`).success).toBe(
      false,
    );
  });
});
