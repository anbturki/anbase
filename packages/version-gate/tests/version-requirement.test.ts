import { describe, expect, test } from "bun:test";
import {
  checkVersion,
  type VersionRequirement,
} from "../src/version-requirement";

describe("checkVersion", () => {
  test("flags a client below the minimum version", () => {
    const requirement: VersionRequirement = { minimumVersion: "2.0.0" };
    expect(checkVersion("1.9.9", requirement)).toEqual({
      belowMinimum: true,
      belowRecommended: false,
    });
  });

  test("a client at exactly the minimum version is not below it", () => {
    const requirement: VersionRequirement = { minimumVersion: "2.0.0" };
    expect(checkVersion("2.0.0", requirement).belowMinimum).toBe(false);
  });

  test("a client above the minimum version is not below it", () => {
    const requirement: VersionRequirement = { minimumVersion: "2.0.0" };
    expect(checkVersion("2.0.1", requirement).belowMinimum).toBe(false);
  });

  test("flags a client below the recommended version, independent of the minimum", () => {
    const requirement: VersionRequirement = {
      minimumVersion: "1.0.0",
      recommendedVersion: "3.0.0",
    };
    expect(checkVersion("2.0.0", requirement)).toEqual({
      belowMinimum: false,
      belowRecommended: true,
    });
  });

  test("an omitted minimumVersion never blocks", () => {
    const requirement: VersionRequirement = { recommendedVersion: "3.0.0" };
    expect(checkVersion("0.0.1", requirement).belowMinimum).toBe(false);
  });

  test("an unparseable client version fails open rather than blocking", () => {
    const requirement: VersionRequirement = { minimumVersion: "2.0.0" };
    expect(checkVersion("not-a-version", requirement)).toEqual({
      belowMinimum: false,
      belowRecommended: false,
    });
  });
});
