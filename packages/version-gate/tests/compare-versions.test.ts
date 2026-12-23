import { describe, expect, test } from "bun:test";
import { compareVersions, parseVersion } from "../src/compare-versions";

describe("parseVersion", () => {
  test("parses a plain major.minor.patch string", () => {
    expect(parseVersion("1.2.3")).toEqual({ major: 1, minor: 2, patch: 3 });
  });

  test("trims surrounding whitespace", () => {
    expect(parseVersion("  1.2.3  ")).toEqual({ major: 1, minor: 2, patch: 3 });
  });

  test("returns null for a pre-release/build metadata suffix", () => {
    expect(parseVersion("1.2.3-beta.1")).toBeNull();
    expect(parseVersion("1.2.3+build.5")).toBeNull();
  });

  test("returns null for a two-component version", () => {
    expect(parseVersion("1.2")).toBeNull();
  });

  test("returns null for a non-numeric component", () => {
    expect(parseVersion("1.x.3")).toBeNull();
  });

  test("returns null for an empty string", () => {
    expect(parseVersion("")).toBeNull();
  });
});

describe("compareVersions", () => {
  test("returns 0 for equal versions", () => {
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
  });

  test("orders by major first", () => {
    expect(compareVersions("2.0.0", "1.9.9")).toBeGreaterThan(0);
  });

  test("orders by minor when major is equal", () => {
    expect(compareVersions("1.3.0", "1.2.9")).toBeGreaterThan(0);
  });

  test("orders by patch when major and minor are equal", () => {
    expect(compareVersions("1.2.4", "1.2.3")).toBeGreaterThan(0);
  });

  test("a lower version compares negative", () => {
    expect(compareVersions("1.0.0", "1.0.1")).toBeLessThan(0);
  });

  test("returns null when either side fails to parse", () => {
    expect(compareVersions("not-a-version", "1.0.0")).toBeNull();
    expect(compareVersions("1.0.0", "not-a-version")).toBeNull();
  });
});
