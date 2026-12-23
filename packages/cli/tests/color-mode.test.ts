import { describe, expect, test } from "bun:test";
import { scanArgv } from "../src/argv";
import { colorFlagsOf } from "../src/contract/color-mode";

describe("colour from the parsed command line", () => {
  test.each([
    [["--color"], ["--color"]],
    [["--color=true"], ["--color"]],
    [["--no-color=true"], ["--no-color"]],
    [
      ["--color", "--no-color"],
      ["--color", "--no-color"],
    ],
    [["list"], []],
    [["list", "--", "--color"], []],
  ] as const)("%j sets %j", (argv, expected) => {
    expect(colorFlagsOf(scanArgv(argv))).toEqual([...expected]);
  });
});
