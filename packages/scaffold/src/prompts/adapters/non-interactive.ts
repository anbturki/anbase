import { InputRequiredError } from "../errors";
import type { Primitive, PromptsApi, SelectOption, Unattended } from "../port";
import { clackDisplay, type PromptIo } from "./display";

interface Question<T> extends Unattended<T> {
  message: string;
}

function answer<T>(question: Question<T>, choices?: readonly string[]): T {
  if (question.unattended !== undefined) return question.unattended;
  throw new InputRequiredError({
    prompt: question.message,
    flag: question.flag,
    choices,
    usage: question.usage,
    cwd: question.cwd,
  });
}

function choicesOf<T extends Primitive>(
  options: readonly SelectOption<T>[],
): string[] {
  return options.map((option) => String(option.value));
}

/**
 * Never reads stdin: clack waits forever on a non-TTY stdin, since its raw
 * mode switch is a no-op there. Each question takes its unattended answer
 * or throws InputRequiredError naming the flag that answers it.
 */
export function nonInteractivePrompts(io?: PromptIo): PromptsApi {
  return {
    ...clackDisplay(io),
    async text(opts) {
      return answer(opts);
    },
    async password(opts) {
      return answer(opts);
    },
    async confirm(opts) {
      return answer(opts);
    },
    async select(opts) {
      return answer(opts, choicesOf(opts.options));
    },
    async multiselect(opts) {
      return answer(opts, choicesOf(opts.options));
    },
  };
}
