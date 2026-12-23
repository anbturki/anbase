import { describe, expect, test } from "bun:test";
import {
  evaluationCeiling,
  isCoveredBy,
  isExactVersion,
  isSemverRange,
} from "./range";

describe("range syntax", () => {
  test("reads caret, tilde, exact and partial alternatives", () => {
    for (const range of [
      "^1.2.3",
      "~0.4",
      "16.3.0",
      "^5 || ^6",
      "1.2",
      "^0.1.0-beta.23",
    ]) {
      expect(isSemverRange(range)).toBe(true);
    }
  });

  test("reads nothing else as a range", () => {
    const others = [
      "latest",
      "*",
      "16.x.x",
      ">=1 <2",
      ">1.0.0 <2.0.0",
      "1 - 2",
      "npm:x@1",
      "github:o/r",
      "file:../x",
      "",
    ];
    for (const spec of others) {
      expect(isSemverRange(spec)).toBe(false);
    }
  });

  test("an exact version is one full version with no operator", () => {
    expect(isExactVersion("1.2.3")).toBe(true);
    expect(isExactVersion("0.1.0-beta.23")).toBe(true);
    expect(isExactVersion("^1.2.3")).toBe(false);
    expect(isExactVersion("1.2")).toBe(false);
    expect(isExactVersion("latest")).toBe(false);
  });

  test("one evaluation covers the caret line, or the tilde line on 0.x", () => {
    expect(evaluationCeiling("1.4.2")).toBe("^1.4.2");
    expect(evaluationCeiling("0.4.2")).toBe("~0.4.2");
  });
});

describe("coverage fails closed", () => {
  test.each([
    ["~1.2.0", "1.2.0"],
    ["1 - 2", "^1.0.0"],
    [">=1.0.0 <3.0.0", "^1.0.0"],
    [">=1.2.0 <1.4.0", "~1.2.0"],
    ["^1.0.0", "~1.0.0 || ^1.5.0"],
    ["1.2.3 - 1.2.9", "1.2.3"],
    [">1.0.0 <2.0.0", "0.1.0"],
    ["^2.0.0", "^1.2.0"],
    ["^1.2.0", "~1.2.0"],
    ["^0.46.0", "^0.44 || ^0.45"],
    ["^0.0", "^0.0.3"],
    ["^1.2.3", "1.2.3"],
    ["0.2.0-rc.1", "^0.1.0"],
    ["0.1.7-rc.1", "^0.1.0"],
    ["next", "latest"],
    ["latest", "*"],
    ["*", "^1.0.0"],
  ])("%s is not inside %s", (spec, evaluated) => {
    expect(isCoveredBy(spec, evaluated)).toBe(false);
  });

  test.each([
    ["^1.4.0", "^1.2.0"],
    ["~1.2.5", "^1.2.0"],
    ["^0.45.1", "^0.44 || ^0.45"],
    ["2.4.13", "^2.5.8 || 2.4.13"],
    ["0.1.0-beta.24", "^0.1.0-beta.23"],
    ["^1.0.0", "~1.0.0 || ^1.1.0"],
    ["^5.9.3", "^5"],
    ["^0.0.3", "^0.0"],
    ["1.2", "~1.2.0"],
    ["1", "^1.0.0"],
    ["1.2.3", "^1.2.3"],
    ["latest", "latest"],
  ])("%s is inside %s", (spec, evaluated) => {
    expect(isCoveredBy(spec, evaluated)).toBe(true);
  });
});
