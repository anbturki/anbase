import { describe, expect, test } from "bun:test";
import {
  type JsonLine,
  jsonLines,
  tokenizeJson,
} from "../src/lib/json-highlight";

function at(lines: JsonLine[], index: number): JsonLine {
  const line = lines[index];
  if (!line) throw new Error(`expected a line at index ${index}`);
  return line;
}

describe("tokenizeJson", () => {
  test("classifies keys, strings, numbers, booleans, and null", () => {
    const kinds = (src: string) => tokenizeJson(src).map((t) => t.kind);
    expect(kinds('{"k":"v"}')).toContain("key");
    expect(kinds('{"k":"v"}')).toContain("str");
    expect(kinds('{"n":42}')).toContain("num");
    expect(kinds('{"b":true}')).toContain("bool");
    expect(kinds('{"z":null}')).toContain("null");
  });

  test("round-trips the exact source text when tokens are concatenated", () => {
    const src = '{\n  "amount": 12.5,\n  "ok": false,\n  "note": null\n}';
    expect(
      tokenizeJson(src)
        .map((t) => t.text)
        .join(""),
    ).toBe(src);
  });
});

describe("jsonLines", () => {
  const render = (line: { spans: { text: string }[] }) =>
    line.spans.map((s) => s.text).join("");

  test("splits pretty-printed JSON into one entry per line", () => {
    const lines = jsonLines(JSON.stringify({ a: 1 }, null, 2));
    expect(lines.map(render)).toEqual(["{", '"a": 1', "}"]);
  });

  test("reports depth from the indentation and strips it from the spans", () => {
    const lines = jsonLines(JSON.stringify({ a: { b: { c: 1 } } }, null, 2));
    expect(lines.map((l) => l.indent)).toEqual([0, 1, 2, 3, 2, 1, 0]);
    expect(render(at(lines, 3))).toBe('"c": 1');
  });

  test("points an opening line at the line that closes it", () => {
    const lines = jsonLines(JSON.stringify({ a: { b: 1 }, c: 2 }, null, 2));
    expect(at(lines, 1).closesAt).toBe(3);
    expect(render(at(lines, 3))).toBe("},");
  });

  test("leaves a line that opens nothing without a close", () => {
    const lines = jsonLines(JSON.stringify({ a: 1 }, null, 2));
    expect(at(lines, 1).closesAt).toBeUndefined();
  });

  test("closes an array at its own bracket, not at an inner one", () => {
    const lines = jsonLines(JSON.stringify({ xs: [[1], [2]] }, null, 2));
    const outer = lines.findIndex((l) => render(l).startsWith('"xs"'));
    expect(at(lines, outer).closesAt).toBe(lines.length - 2);
    expect(render(at(lines, lines.length - 2))).toBe("]");
  });

  test("does not split on an escaped newline inside a string", () => {
    const lines = jsonLines(JSON.stringify({ a: "one\ntwo" }, null, 2));
    expect(lines).toHaveLength(3);
    expect(render(at(lines, 1))).toBe('"a": "one\\ntwo"');
  });

  test("handles a bare scalar document", () => {
    expect(jsonLines("null").map(render)).toEqual(["null"]);
  });
});
