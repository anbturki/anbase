import { resolve } from "node:path";
import {
  PROMPT_MODE,
  type PromptMode,
  type Unattended,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { canPrompt, type PromptConditions } from "./output-mode";
import { flagSpelling } from "./spelling";

export const YES_FLAG = flagSpelling(BOOLEAN_FLAG.yes);

/** ci-info's rule for the CI variable: set and not the string "false". */
export function isCiEnv(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  const ci = env.CI;
  return ci !== undefined && ci !== "" && ci !== "false";
}

/** The prompt mode main() selects once per run. */
export function promptModeOf(conditions: PromptConditions): PromptMode {
  if (canPrompt(conditions)) return PROMPT_MODE.interactive;
  return PROMPT_MODE.nonInteractive;
}

/**
 * A confirm before writes: with no one to ask, the run needs --yes rather
 * than taking a default, so consent is always stated (as gh does for
 * `repo delete`).
 */
export function confirmedByYes(
  usage: string,
  cwd: string,
): Unattended<boolean> {
  return { flag: YES_FLAG, usage, cwd: resolve(cwd) };
}
