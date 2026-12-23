import { describe, expect, test } from "bun:test";
import { DNS_LABEL_MAX_LENGTH, slugify } from "../src/index";

describe("slugify", () => {
  test("collapses accented letters to their base letter, not per-letter hyphens", () => {
    expect(slugify("Café Über")).toBe("cafe-uber");
  });

  test("lowercases and collapses whitespace runs to a single hyphen", () => {
    expect(slugify("Acme   Inc.")).toBe("acme-inc");
  });

  test("strips leading and trailing separators", () => {
    expect(slugify("  --Acme--  ")).toBe("acme");
  });

  test("caps the result at the DNS label limit by default", () => {
    const long = "a".repeat(100);
    const result = slugify(long);
    expect(result.length).toBe(DNS_LABEL_MAX_LENGTH);
  });

  test("never ends on a separator after truncation", () => {
    const name = `${"a".repeat(62)} b`;
    const result = slugify(name, 63);
    expect(result.endsWith("-")).toBe(false);
  });

  test("falls back to a usable label when nothing survives", () => {
    expect(slugify("!!!")).toBe("untitled");
  });

  test("respects a caller-supplied max length", () => {
    expect(slugify("abcdefgh", 4)).toBe("abcd");
  });
});
