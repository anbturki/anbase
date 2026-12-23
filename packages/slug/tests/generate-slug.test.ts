import { describe, expect, test } from "bun:test";
import { DNS_LABEL_MAX_LENGTH, generateSlug } from "../src/index";

const SLUG_PATTERN = /^[a-z0-9-]+-[0-9a-z]{6}$/;

describe("generateSlug", () => {
  test("appends a 6-character base36 suffix after a hyphen", () => {
    expect(generateSlug("Acme Inc")).toMatch(SLUG_PATTERN);
  });

  test("stays within the DNS label limit", () => {
    const long = "a".repeat(100);
    expect(generateSlug(long).length).toBeLessThanOrEqual(DNS_LABEL_MAX_LENGTH);
  });

  test("produces a different suffix on each call", () => {
    const first = generateSlug("Acme Inc");
    const second = generateSlug("Acme Inc");
    expect(first).not.toBe(second);
  });

  test("falls back to the untitled base when nothing survives slugify", () => {
    expect(generateSlug("!!!")).toMatch(/^untitled-[0-9a-z]{6}$/);
  });
});
