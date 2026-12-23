import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { ConfigError, loadEnv } from "../src/index";

const Schema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.string().optional(),
});

describe("loadEnv", () => {
  test("parses a valid environment", () => {
    const env = loadEnv(Schema, { DATABASE_URL: "postgres://localhost/db" });
    expect(env.DATABASE_URL).toBe("postgres://localhost/db");
  });

  test("throws ConfigError naming the bad key, not its value", () => {
    let caught: unknown;
    try {
      loadEnv(Schema, { DATABASE_URL: "not-a-url" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const message = (caught as ConfigError).message;
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("not-a-url");
  });

  test("throws ConfigError when a required key is missing", () => {
    expect(() => loadEnv(Schema, {})).toThrow(ConfigError);
  });

  test("defaults to process.env when no env argument is given", () => {
    process.env.ANBASE_ENV_TEST_KEY = "present";
    const env = loadEnv(z.object({ ANBASE_ENV_TEST_KEY: z.string() }));
    expect(env.ANBASE_ENV_TEST_KEY).toBe("present");
    delete process.env.ANBASE_ENV_TEST_KEY;
  });
});
