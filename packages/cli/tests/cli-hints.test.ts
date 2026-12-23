import { describe, expect, test } from "bun:test";
import { CLI_ERROR_CODES } from "../src/contract/codes";
import { CLI_COMMANDS } from "../src/contract/commands";
import { cliErrorHint, cliErrorHints } from "../src/contract/hints";
import { COMMAND_USAGE, helpText } from "../src/flags/usage";
import { unknownFlags, unknownNames } from "./support/named-commands";

describe("hints and usage lines name only commands and flags that exist", () => {
  test("the check refuses a command, a flag and a pairing that do not exist", () => {
    expect(unknownNames("re-run anbase upgrayd --apply.")).toEqual([
      "anbase upgrayd is no command",
    ]);
    expect(unknownNames("pass --forse to drop them.")).toEqual([
      "--forse is no flag",
    ]);
    expect(unknownNames("then re-run anbase doctor --apply.")).toEqual([
      "anbase doctor does not accept --apply",
    ]);
    expect(unknownNames("then re-run anbase upgrade --apply.")).toEqual([]);
    expect(
      unknownNames("run anbase upgrade db --answer db.nope=1 --apply."),
    ).toEqual(["db.nope is no answer"]);
    expect(
      unknownNames(
        "run anbase upgrade db --answer db.hyperdriveIds=x --apply.",
      ),
    ).toEqual([]);
  });

  test.each([...CLI_ERROR_CODES])("the %s hint", (code) => {
    expect(unknownNames(cliErrorHint(code) ?? "")).toEqual([]);
  });

  test("hints name their commands and flags", () => {
    const hints = cliErrorHints();
    expect(hints.UPGRADE_BLOCKED).toBe(
      "Settle each conflict with --keep or --take, then re-run anbase upgrade --apply.",
    );
    expect(hints.CHECK_FAILED).toContain("re-run anbase doctor.");
    expect(hints.RELEASE_MISSING_CHANGES).toContain("pass --force to drop");
  });

  test.each([...CLI_COMMANDS])("the %s usage line", (command) => {
    const usage = COMMAND_USAGE[command];
    expect(usage).toStartWith(`anbase ${command}`);
    expect(unknownNames(usage)).toEqual([]);
  });

  test("help names only flags that exist", () => {
    const biomeWrite = "--write is no flag";
    expect(
      unknownFlags(helpText()).filter((problem) => problem !== biomeWrite),
    ).toEqual([]);
  });
});
