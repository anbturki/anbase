import { describe, expect, test } from "bun:test";
import {
  closestMatch,
  editDistance,
  SUGGESTION_LIMITS,
} from "../src/flags/suggest";

describe("editDistance", () => {
  test.each([
    { from: "", to: "", distance: 0 },
    { from: "", to: "cwd", distance: 3 },
    { from: "cwd", to: "", distance: 3 },
    { from: "dryrun", to: "dry-run", distance: 1 },
    { from: "froce", to: "force", distance: 2 },
    { from: "kitten", to: "sitting", distance: 3 },
    { from: "apply", to: "apply", distance: 0 },
  ])("$from -> $to is $distance", ({ from, to, distance }) => {
    expect(editDistance(from, to)).toBe(distance);
    expect(editDistance(to, from)).toBe(distance);
  });
});

describe("closestMatch", () => {
  const flags = ["answer", "yes", "force", "dry-run", "no-bump", "cwd"];

  test("one or two edits away is suggested", () => {
    expect(closestMatch("dryrun", flags)).toBe("dry-run");
    expect(closestMatch("froce", flags)).toBe("force");
    expect(closestMatch("cwd", flags)).toBe("cwd");
  });

  test(`more than ${SUGGESTION_LIMITS.maxDistance} edits is not`, () => {
    expect(closestMatch("kitten", ["sitting"])).toBeUndefined();
  });

  test(`a short word needs more than ${SUGGESTION_LIMITS.minSimilarity * 100}% of it unchanged`, () => {
    expect(editDistance("to", "yes")).toBe(3);
    expect(closestMatch("to", flags)).toBeUndefined();
    expect(editDistance("ab", "yes")).toBe(3);
    expect(closestMatch("x", ["yes"])).toBeUndefined();
    expect(closestMatch("ye", ["yes"])).toBe("yes");
    expect(closestMatch("yx", ["yes"])).toBeUndefined();
  });

  test("the nearest wins, and the first listed wins a tie", () => {
    expect(closestMatch("forc", ["force", "fork"])).toBe("force");
    expect(closestMatch("pin", ["pun", "pan"])).toBe("pun");
  });

  test("no candidates, no suggestion", () => {
    expect(closestMatch("cwd", [])).toBeUndefined();
  });
});
