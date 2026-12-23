import { COLOR_FLAGS, colorSupport } from "@anbase/scaffold";
import { BOOLEAN_FLAG, flagBool, type ParsedArgv } from "../argv";
import { flagSpelling } from "./spelling";

/**
 * The colour switches the parsed line set, in the one spelling `colorSupport`
 * reads, so `--color=true` and `--no-color=true` count as the switches.
 */
export function colorFlagsOf(line: Pick<ParsedArgv, "flags">): string[] {
  const switches: string[] = [];
  if (flagBool(line.flags, BOOLEAN_FLAG.color)) {
    switches.push(flagSpelling(COLOR_FLAGS.color));
  }
  if (flagBool(line.flags, BOOLEAN_FLAG.noColor)) {
    switches.push(flagSpelling(COLOR_FLAGS.noColor));
  }
  return switches;
}

/**
 * Whether this run colours its output: `colorSupport`'s rule over the
 * environment and the parsed switches, never the raw argv (a `--color` after
 * `--` is a positional). It keeps picocolors' CI rule (`CI=false` counts)
 * rather than `isCiEnv`, which prompts use, so piped output is unchanged.
 */
export function colorEnabledFor(line: Pick<ParsedArgv, "flags">): boolean {
  return colorSupport({
    env: process.env,
    argv: colorFlagsOf(line),
    platform: process.platform,
    stdout: process.stdout,
  });
}
