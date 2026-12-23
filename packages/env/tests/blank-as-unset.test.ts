import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { blankAsUnset, loadEnv } from "../src/index";

describe("blankAsUnset", () => {
  test("treats an empty string as absent, not a format failure", () => {
    const Schema = z.object({
      FEATURE_FLAG_URL: blankAsUnset(z.string().url()),
    });
    const env = loadEnv(Schema, { FEATURE_FLAG_URL: "" });
    expect(env.FEATURE_FLAG_URL).toBeUndefined();
  });

  test("still validates a non-empty value", () => {
    const Schema = z.object({
      FEATURE_FLAG_URL: blankAsUnset(z.string().url()),
    });
    expect(() => loadEnv(Schema, { FEATURE_FLAG_URL: "not-a-url" })).toThrow();
  });

  test("passes through a valid non-empty value", () => {
    const Schema = z.object({
      FEATURE_FLAG_URL: blankAsUnset(z.string().url()),
    });
    const env = loadEnv(Schema, { FEATURE_FLAG_URL: "https://example.com" });
    expect(env.FEATURE_FLAG_URL).toBe("https://example.com");
  });

  test("stays undefined when the key is missing entirely", () => {
    const Schema = z.object({
      FEATURE_FLAG_URL: blankAsUnset(z.string().url()),
    });
    const env = loadEnv(Schema, {});
    expect(env.FEATURE_FLAG_URL).toBeUndefined();
  });
});
