import { describe, expect, test } from "bun:test";
import { sliceText } from "../src/tools/shared";

describe("sliceText", () => {
  test("pages by the configured size", () => {
    expect(sliceText("abcdef", 0, 4)).toEqual({
      content: "abcd",
      truncated: true,
      nextOffset: 4,
    });
    expect(sliceText("abcdef", 4, 4)).toEqual({
      content: "ef",
      truncated: false,
      nextOffset: null,
    });
  });

  test("never ends a page between the halves of a surrogate pair", () => {
    const text = "abc\u{1F600}def";
    const first = sliceText(text, 0, 4);
    expect(first.content).toBe("abc");
    expect(first.nextOffset).toBe(3);
    expect(sliceText(text, 3, 4).content).toBe("\u{1F600}de");
  });
});
