import { BOOLEAN_FLAG } from "../argv";
import { VALUE_FLAG } from "../commands/flags";
import type { CliErrorCode } from "./codes";
import { CLI_COMMAND } from "./commands";
import { cliLine, flagSpelling } from "./spelling";

type HintTable = Partial<Record<CliErrorCode, string>>;

function hintTable(): HintTable {
  const apply = flagSpelling(BOOLEAN_FLAG.apply);
  const upgradeApply = cliLine(CLI_COMMAND.upgrade, apply);
  return {
    INPUT_REQUIRED: "Pass each flag or argument named in missing, then re-run.",
    UPGRADE_CONFLICTED: `Resolve the inline <<<<<<< local / >>>>>>> anbase markers, then re-run ${cliLine(CLI_COMMAND.upgrade)}.`,
    MANIFEST_UNSUPPORTED:
      "Install a newer @anbase/cli as the project's devDependency, then re-run.",
    UPGRADE_BLOCKED: `Settle each conflict with ${flagSpelling(VALUE_FLAG.keep)} or ${flagSpelling(VALUE_FLAG.take)}, then re-run ${upgradeApply}.`,
    UPGRADE_HOOK_FAILED: `The files are written; fix the cause, then re-run ${upgradeApply}.`,
    DROPPED_DELETE_FAILED: `Fix the cause (a permission, a lock), then re-run ${upgradeApply}.`,
    FLOOR_UNMET: `A module's security floor is unmet. For each entry in data.unmetFloors, run bun add '<package>@<raiseTo>' in its workspace (an entry with byHand: set raiseTo in each listed group of that package.json, then bun install), then re-run ${upgradeApply}.`,
    CHECK_FAILED: `Each finding with severity error names its fix; clear them, then re-run ${cliLine(CLI_COMMAND.doctor)}.`,
    AUTH_GENERATE_FAILED:
      "The run already retried the auth CLI at its evaluated range. Fix the error the auth CLI printed, or make the registry serve the version the message names (bun info), then re-run the command.",
    RELEASE_MISSING_CHANGES: `Upstream the changes and wait for a release that holds them, or pass ${flagSpelling(BOOLEAN_FLAG.force)} to drop them.`,
  };
}

/**
 * The hint the JSON error object carries for `code`; human output prints the
 * message as it always did. Built when asked, from the command and flag
 * constants, so a renamed command or flag renames every hint.
 */
export function cliErrorHint(code: CliErrorCode): string | undefined {
  return hintTable()[code];
}

/** Every hint, for checks that each names only commands and flags that exist. */
export function cliErrorHints(): Readonly<HintTable> {
  return hintTable();
}
