import { describe, expect, test } from "bun:test";
import { jsonLines } from "../src/lib/json-highlight";
import { jsonLinePaths, matchesJsonPath } from "../src/lib/json-paths";
import { shortenJsonString } from "../src/lib/json-truncate";

function pathsOf(value: unknown): (string | undefined)[] {
  const lines = jsonLines(JSON.stringify(value, null, 2));
  return jsonLinePaths(lines).map((segments) => segments?.join("."));
}

describe("jsonLinePaths", () => {
  test("gives each value line its key path and closers none", () => {
    expect(pathsOf({ a: { b: "x" }, c: ["y", { d: "z" }], e: [] })).toEqual([
      "",
      "a",
      "a.b",
      undefined,
      "c",
      "c.0",
      "c.1",
      "c.1.d",
      undefined,
      undefined,
      "e",
      undefined,
    ]);
  });

  test("decodes escaped keys and indexes a root array", () => {
    expect(pathsOf([{ 'q"k': 1 }, 2])).toEqual([
      "",
      "0",
      '0.q"k',
      undefined,
      "1",
      undefined,
    ]);
  });
});

describe("matchesJsonPath", () => {
  test("matches whole paths, with * for exactly one segment", () => {
    expect(matchesJsonPath(["a", "b"], ["a.b"])).toBe(true);
    expect(matchesJsonPath(["a", "b"], ["a"])).toBe(false);
    expect(matchesJsonPath(["m", "3", "c"], ["m.*.c"])).toBe(true);
    expect(matchesJsonPath(["m", "3", "x", "c"], ["m.*.c"])).toBe(false);
  });
});

describe("shortenJsonString", () => {
  test("returns undefined when the value fits", () => {
    expect(shortenJsonString('"abc"', { maxLength: 3 })).toBeUndefined();
    expect(shortenJsonString('"abc"', {})).toBeUndefined();
  });

  test("keeps an encoded head and the decoded whole", () => {
    expect(shortenJsonString('"a\\nb\\nc"', { maxLines: 1 })).toEqual({
      full: "a\nb\nc",
      head: '"a',
    });
    expect(shortenJsonString('"a\\"bcd"', { maxLength: 2 })).toEqual({
      full: 'a"bcd',
      head: '"a\\"',
    });
  });
});
