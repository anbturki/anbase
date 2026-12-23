import { describe, expect, test } from "bun:test";
import { sep } from "node:path";
import { pathIn } from "../src/path-in";

describe("pathIn", () => {
  test("joins a plain key under the root", () => {
    expect(pathIn("/data/objects", "a/b.txt")).toBe(
      `/data/objects${sep}a${sep}b.txt`,
    );
  });

  test("rejects a key that escapes the root via ..", () => {
    expect(() => pathIn("/data/objects", "../secret.txt")).toThrow();
  });

  test("rejects a key that is itself an absolute path", () => {
    expect(() => pathIn("/data/objects", "/etc/passwd")).toThrow();
  });

  test("rejects a sibling directory that merely shares the root's prefix", () => {
    expect(() => pathIn("/data/objects", "../objects-evil/x")).toThrow();
  });

  test("rejects an empty key", () => {
    expect(() => pathIn("/data/objects", "")).toThrow();
  });
});
