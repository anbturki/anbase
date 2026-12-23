import { describe, expect, test } from "bun:test";
import { redactIfUrl, redactUrl } from "../src/redact-url";

describe("redactUrl", () => {
  test("drops the password", () => {
    expect(redactUrl("postgres://shop:secret@db:5432/shop")).toBe(
      "postgres://shop@db:5432/shop",
    );
  });

  test("never leaves the password anywhere in the output", () => {
    const redacted = redactUrl("postgres://u:hunter2@db:5432/shop");
    expect(redacted).not.toInclude("hunter2");
  });

  test("leaves a credential-free url alone", () => {
    expect(redactUrl("postgres://db:5432/shop")).toBe(
      "postgres://db:5432/shop",
    );
  });

  test("refuses to echo something it could not parse", () => {
    expect(redactUrl("not a url:with@stuff")).toBe("[unparseable]");
  });

  test("does not leak the unparseable raw value into the placeholder", () => {
    const secretLookingInput = "not-a-url-but-has-a-token-abc123";
    expect(redactUrl(secretLookingInput)).not.toInclude(secretLookingInput);
  });
});

describe("redactIfUrl", () => {
  test("redacts a value that is a url", () => {
    expect(redactIfUrl("postgres://shop:secret@db:5432/shop")).toBe(
      "postgres://shop@db:5432/shop",
    );
  });

  test("passes a non-url value through unchanged, rather than failing closed", () => {
    expect(redactIfUrl("3700")).toBe("3700");
    expect(redactIfUrl("production")).toBe("production");
    expect(redactIfUrl("true")).toBe("true");
  });
});
