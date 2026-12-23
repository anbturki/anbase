import { describe, expect, test } from "bun:test";
import { NEXT_CONFIG_PRESET, SECURITY_HEADERS, withPreset } from "../src/index";

describe("withPreset", () => {
  test("applies the preset defaults", () => {
    expect(withPreset({}).reactStrictMode).toBe(true);
  });

  test("the caller's own keys survive", () => {
    expect(withPreset({ basePath: "/app" }).basePath).toBe("/app");
  });

  test("does not mutate the preset", () => {
    withPreset({ poweredByHeader: true });
    expect(NEXT_CONFIG_PRESET.poweredByHeader).toBe(false);
  });
});

describe("SECURITY_HEADERS", () => {
  test("every entry is a non-empty key/value pair", () => {
    for (const header of SECURITY_HEADERS) {
      expect(header.key.length).toBeGreaterThan(0);
      expect(header.value.length).toBeGreaterThan(0);
    }
  });
});
