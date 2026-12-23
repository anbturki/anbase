import { BOOLEAN_FLAG, flagBool, type ParsedArgv } from "../argv";
import {
  GLOBAL_FLAG_TABLE,
  type GlobalFlagName,
} from "../commands/accepted-flags";

function isGlobalFlag(flag: string): flag is GlobalFlagName {
  return Object.hasOwn(GLOBAL_FLAG_TABLE, flag);
}

/** Flags every command accepts, read off the parser's global table. */
export const GLOBAL_FLAGS: readonly GlobalFlagName[] =
  Object.keys(GLOBAL_FLAG_TABLE).filter(isGlobalFlag);

export const OUTPUT_MODES = ["human", "json"] as const;
export type OutputMode = (typeof OUTPUT_MODES)[number];
export const OUTPUT_MODE = {
  human: "human",
  json: "json",
} as const satisfies Record<string, OutputMode>;

export function outputModeOf(argv: Pick<ParsedArgv, "flags">): OutputMode {
  if (flagBool(argv.flags, BOOLEAN_FLAG.json)) return OUTPUT_MODE.json;
  return OUTPUT_MODE.human;
}

export interface PromptConditions {
  stdinTTY: boolean;
  stdoutTTY: boolean;
  json: boolean;
  noInput: boolean;
  yes: boolean;
  ci: boolean;
}

/** A prompt needs a person at a terminal who has not asked to be left alone. */
export function canPrompt(conditions: PromptConditions): boolean {
  const atTerminal = conditions.stdinTTY && conditions.stdoutTTY;
  const optedOut =
    conditions.json || conditions.noInput || conditions.yes || conditions.ci;
  return atTerminal && !optedOut;
}
