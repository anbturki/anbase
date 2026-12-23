import { describe, expect, test } from "bun:test";
import {
  createLogger,
  isAdoptableRequestId,
  isLogLevel,
  REDACTED_PATHS,
  REDACTION_CENSOR,
  resolveRequestId,
} from "../src/index";

describe("createLogger", () => {
  test("uses the requested level", () => {
    expect(createLogger({ name: "t", level: "debug" }).level).toBe("debug");
  });

  test("defaults the level when none is given", () => {
    expect(createLogger({ name: "t" }).level).toBe("info");
  });

  test("redacts a secret-bearing field and keeps the rest", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info({ authorization: "Bearer abc", route: "/health" }, "served");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(entry.authorization).toBe(REDACTION_CENSOR);
    expect(entry.route).toBe("/health");
  });

  test("the redaction list covers the obvious credential fields", () => {
    expect(REDACTED_PATHS).toContain("authorization");
    expect(REDACTED_PATHS).toContain("cookie");
  });

  test("redacts a credential nested one level down", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info({ credential: { id: "cred_1", secret: "s3cr3t" } }, "loaded");
    const entry = JSON.parse(lines[0] ?? "{}") as {
      credential: Record<string, unknown>;
    };
    expect(entry.credential.id).toBe("cred_1");
    expect(entry.credential.secret).toBe(REDACTION_CENSOR);
  });

  test("redacts a consumer-supplied path alongside the shared list", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      redact: ["DEPLOY_KEY"],
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info({ DEPLOY_KEY: "abc", authorization: "Bearer abc" }, "served");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(entry.DEPLOY_KEY).toBe(REDACTION_CENSOR);
    expect(entry.authorization).toBe(REDACTION_CENSOR);
  });

  test("writes nothing at the silent level", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      level: "silent",
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.fatal("ignored");
    expect(lines).toHaveLength(0);
  });

  test("mixin fields reach every line with no per-call argument", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      mixin: () => ({ requestId: "req_ambient" }),
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info("served");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(entry.requestId).toBe("req_ambient");
  });

  test("a call-site field wins over the mixin's own field of the same name", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      mixin: () => ({ requestId: "req_ambient" }),
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info({ requestId: "req_explicit" }, "served");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(entry.requestId).toBe("req_explicit");
  });

  test("redaction applies to a field the mixin adds, not just call-site fields", () => {
    const lines: string[] = [];
    const logger = createLogger({
      name: "t",
      mixin: () => ({ authorization: "Bearer ambient-token" }),
      destination: { write: (chunk: string) => lines.push(chunk) },
    });
    logger.info("served");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(entry.authorization).toBe(REDACTION_CENSOR);
  });
});

describe("isLogLevel", () => {
  test("accepts a known level and rejects an unknown one", () => {
    expect(isLogLevel("warn")).toBe(true);
    expect(isLogLevel("chatty")).toBe(false);
  });
});

describe("resolveRequestId", () => {
  test("adopts a well-formed supplied id", () => {
    expect(resolveRequestId("abc-123-def")).toBe("abc-123-def");
  });

  test("replaces a malformed or absent id", () => {
    expect(isAdoptableRequestId("short")).toBe(false);
    expect(resolveRequestId("short")).not.toBe("short");
    expect(resolveRequestId(null).length).toBeGreaterThan(0);
  });

  test("refuses an id carrying header-injection characters", () => {
    expect(isAdoptableRequestId("aaaaaaaa\r\nX-Evil: 1")).toBe(false);
  });

  test("uses the custom generator when the supplied id is not adoptable", () => {
    expect(resolveRequestId(null, { generate: () => "custom-id" })).toBe(
      "custom-id",
    );
  });

  test("never calls the custom generator when the supplied id is adoptable", () => {
    let calls = 0;
    const generate = () => {
      calls += 1;
      return "custom-id";
    };
    expect(resolveRequestId("abc-123-def", { generate })).toBe("abc-123-def");
    expect(calls).toBe(0);
  });
});
