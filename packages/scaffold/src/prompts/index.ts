import type { PromptIo } from "./adapters/display";
import { interactivePrompts } from "./adapters/interactive";
import { nonInteractivePrompts } from "./adapters/non-interactive";
import { PROMPT_MODE, type PromptMode, type PromptsApi } from "./port";

export type { PromptIo } from "./adapters/display";
export {
  CANCELLED_MESSAGE,
  type InputRequiredDetails,
  InputRequiredError,
  PromptCancelledError,
} from "./errors";
export {
  type ConfirmPrompt,
  type MultiselectPrompt,
  type PasswordPrompt,
  PROMPT_MODE,
  PROMPT_MODES,
  type Primitive,
  type PromptMode,
  type PromptsApi,
  type SelectOption,
  type SelectPrompt,
  type TextPrompt,
  type Unattended,
} from "./port";

export function createPrompts(mode: PromptMode, io?: PromptIo): PromptsApi {
  switch (mode) {
    case PROMPT_MODE.interactive:
      return interactivePrompts(io);
    case PROMPT_MODE.nonInteractive:
      return nonInteractivePrompts(io);
  }
}

/** Whether stdin and stdout are terminals, the only place a question can be answered. */
export interface PromptTerminal {
  stdinTTY: boolean;
  stdoutTTY: boolean;
}

/** The mode before anyone configures one: ask only at a terminal, so an SDK caller without one never waits on stdin. */
export function defaultPromptMode(terminal: PromptTerminal): PromptMode {
  if (terminal.stdinTTY && terminal.stdoutTTY) return PROMPT_MODE.interactive;
  return PROMPT_MODE.nonInteractive;
}

function processTerminal(): PromptTerminal {
  return {
    stdinTTY: process.stdin.isTTY === true,
    stdoutTTY: process.stdout.isTTY === true,
  };
}

// One process-wide choice: commands and every module's ctx share `prompts`,
// and the CLI picks the mode once in main() before any command runs. Without
// that call the mode is settled from the terminal on the first question.
let configured: PromptsApi | undefined;

function active(): PromptsApi {
  configured ??= createPrompts(defaultPromptMode(processTerminal()));
  return configured;
}

/** Selects how every later question is answered. Until called, `defaultPromptMode` decides. */
export function configurePrompts(mode: PromptMode, io?: PromptIo): void {
  configured = createPrompts(mode, io);
}

export const prompts: PromptsApi = {
  intro: (message) => active().intro(message),
  outro: (message) => active().outro(message),
  note: (message, title) => active().note(message, title),
  text: (opts) => active().text(opts),
  password: (opts) => active().password(opts),
  confirm: (opts) => active().confirm(opts),
  select: (opts) => active().select(opts),
  multiselect: (opts) => active().multiselect(opts),
};
