import { afterEach, describe, expect, mock, test } from "bun:test";
import { colors, configureColors } from "@anbase/scaffold";
import { EXIT_CODES } from "../src/contract/codes";
import type { Reporter } from "../src/contract/reporter";

const seen: string[] = [];

// Records the colour in force while the command runs, which is what a module
// log or a coloured message would print with.
mock.module("../src/run-line", () => ({
  envelopeCommandOf: () => undefined,
  runLine: async (_line: unknown, _io: unknown, reporter: Reporter) => {
    seen.push(colors.bold("x"));
    reporter.succeed("list", { data: {}, human: "" });
    return EXIT_CODES.ok;
  },
}));

const { runCliJson } = await import("../src/mcp/execute");
const ESCAPE = "\u001b[";

describe("runCliJson colour per call", () => {
  afterEach(() => {
    seen.length = 0;
    configureColors(false);
  });

  test("--color=true colours the call while the process does not", async () => {
    configureColors(false);
    await runCliJson(["list", "--color=true"]);
    expect(seen).toEqual([`${ESCAPE}1mx${ESCAPE}22m`]);
    expect(colors.bold("x")).toBe("x");
  });

  test("--no-color=true turns colour off for the call while the process colours", async () => {
    configureColors(true);
    await runCliJson(["list", "--no-color=true"]);
    expect(seen).toEqual(["x"]);
    expect(colors.bold("x")).toStartWith(ESCAPE);
  });
});
