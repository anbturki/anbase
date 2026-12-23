import { describe, expect, test } from "bun:test";
import { assertAllowedScheme } from "../src/url-scheme";

describe("assertAllowedScheme", () => {
  test("accepts http and https", () => {
    expect(() =>
      assertAllowedScheme(new URL("http://example.com")),
    ).not.toThrow();
    expect(() =>
      assertAllowedScheme(new URL("https://example.com")),
    ).not.toThrow();
  });

  test("rejects a file: URL", () => {
    expect(() => assertAllowedScheme(new URL("file:///etc/passwd"))).toThrow();
  });

  test("rejects other scheme-smuggling vectors", () => {
    expect(() =>
      assertAllowedScheme(new URL("gopher://example.com")),
    ).toThrow();
    expect(() => assertAllowedScheme(new URL("ftp://example.com"))).toThrow();
  });
});
