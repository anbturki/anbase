import { describe, expect, test } from "bun:test";
import { createMerger, MERGER_KINDS, MergeError } from "../src/merge";

const BASE = "a\nb\nc\nd\ne\n";
// git's xdiff folds conflicts closer than a few lines into one hunk.
const SPACER = "1\n2\n3\n4\n5\n6\n";

describe.each([...MERGER_KINDS])("%s merger", (kind) => {
  const merger = createMerger(kind);

  test("non-overlapping changes merge with no conflicts", async () => {
    const result = await merger.merge({
      local: "A\nb\nc\nd\ne\n",
      base: BASE,
      other: "a\nb\nc\nd\nE\n",
    });
    expect(result).toEqual({ content: "A\nb\nc\nd\nE\n", conflicts: 0 });
  });

  test("overlapping changes count conflicts and carry labelled markers", async () => {
    const result = await merger.merge({
      local: `${BASE.replace("b\n", "B\n")}${SPACER}local\n`,
      base: `${BASE}${SPACER}tail\n`,
      other: `${BASE.replace("b\n", "X\n")}${SPACER}other\n`,
    });
    expect(result.conflicts).toBe(2);
    expect(result.content).toContain(
      "<<<<<<< local\nB\n=======\nX\n>>>>>>> anbase\n",
    );
  });

  test("diff is empty for equal text and unified otherwise", async () => {
    expect(await merger.diff(BASE, BASE, "x.txt")).toBe("");
    const diff = await merger.diff(BASE, "a\nb\nc\nd\nE\n", "dir/x.txt");
    expect(diff).toContain("--- local/dir/x.txt\n+++ anbase/dir/x.txt");
    expect(diff).toContain("-e\n+E");
  });
});

describe("MergeError", () => {
  test("names the adapter and exit code", () => {
    const err = new MergeError("git", 255, "fatal: nope\n");
    expect(err.message).toBe("git merge failed (exit 255): fatal: nope");
  });
});
