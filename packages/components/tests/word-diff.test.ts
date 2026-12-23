import { describe, expect, test } from "bun:test";
import { DIFF_PART_TYPES, wordDiff } from "../src/lib/word-diff";

function rebuild(parts: ReturnType<typeof wordDiff>, side: "before" | "after") {
  const skip = side === "before" ? "add" : "del";
  return parts
    .filter((part) => part.type !== skip)
    .map((part) => part.text)
    .join("");
}

describe("wordDiff", () => {
  test("identical strings are one same part", () => {
    expect(wordDiff("the quick fox", "the quick fox")).toEqual([
      { type: "same", text: "the quick fox" },
    ]);
  });

  test("two empty strings produce no parts", () => {
    expect(wordDiff("", "")).toEqual([]);
  });

  test("empty before is a pure add", () => {
    expect(wordDiff("", "hello world")).toEqual([
      { type: "add", text: "hello world" },
    ]);
  });

  test("empty after is a pure delete", () => {
    expect(wordDiff("hello world", "")).toEqual([
      { type: "del", text: "hello world" },
    ]);
  });

  test("fully different strings are one del then one add", () => {
    expect(wordDiff("alpha beta", "gamma delta")).toEqual([
      { type: "del", text: "alpha beta" },
      { type: "add", text: "gamma delta" },
    ]);
  });

  test("a change at the start keeps the shared suffix", () => {
    expect(wordDiff("red fox jumps", "blue fox jumps")).toEqual([
      { type: "del", text: "red" },
      { type: "add", text: "blue" },
      { type: "same", text: " fox jumps" },
    ]);
  });

  test("a change at the end keeps the shared prefix", () => {
    expect(wordDiff("the fox jumps", "the fox sleeps")).toEqual([
      { type: "same", text: "the fox " },
      { type: "del", text: "jumps" },
      { type: "add", text: "sleeps" },
    ]);
  });

  test("a middle change keeps both prefix and suffix", () => {
    expect(wordDiff("a b c", "a x c")).toEqual([
      { type: "same", text: "a " },
      { type: "del", text: "b" },
      { type: "add", text: "x" },
      { type: "same", text: " c" },
    ]);
  });

  test("a pure insertion has no del part", () => {
    expect(wordDiff("a c", "a b c")).toEqual([
      { type: "same", text: "a " },
      { type: "add", text: "b " },
      { type: "same", text: "c" },
    ]);
  });

  test("repeated words never let prefix and suffix overlap", () => {
    const parts = wordDiff("a a", "a a a");
    expect(rebuild(parts, "before")).toBe("a a");
    expect(rebuild(parts, "after")).toBe("a a a");
  });

  test("unicode words and whitespace survive intact", () => {
    const before = "héllo 世界 👋🏽 done";
    const after = "héllo 地球 👋🏽 done";
    expect(wordDiff(before, after)).toEqual([
      { type: "same", text: "héllo " },
      { type: "del", text: "世界" },
      { type: "add", text: "地球" },
      { type: "same", text: " 👋🏽 done" },
    ]);
  });

  test("both sides reconstruct exactly, including newlines and tabs", () => {
    const before = "line one\n\tindented  twice";
    const after = "line two\n\tindented  twice";
    const parts = wordDiff(before, after);
    expect(rebuild(parts, "before")).toBe(before);
    expect(rebuild(parts, "after")).toBe(after);
  });

  test("only emits known part types", () => {
    for (const part of wordDiff("x y z", "x q z")) {
      expect(DIFF_PART_TYPES).toContain(part.type);
    }
  });
});
