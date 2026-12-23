export const CANCELLED_MESSAGE = "Cancelled.";

export interface InputRequiredDetails {
  /** The question's message, as a prompt would have shown it. */
  prompt: string;
  flag?: string;
  choices?: readonly string[];
  usage?: string;
  cwd?: string;
}

function inputRequiredMessage(details: InputRequiredDetails): string {
  const question = `"${details.prompt}" needs an answer, and this run does not prompt (no terminal, or --json, --no-input, --yes or CI is set).`;
  if (details.flag === undefined) return `${question} Run it in a terminal.`;
  const choices = details.choices?.length
    ? ` (one of: ${details.choices.join(", ")})`
    : "";
  return `${question} Pass ${details.flag}${choices}.`;
}

/** A question with no unattended answer was asked where no one can answer it. */
export class InputRequiredError extends Error {
  readonly prompt: string;
  readonly flag?: string;
  readonly choices?: readonly string[];
  readonly usage?: string;
  readonly cwd?: string;

  constructor(details: InputRequiredDetails) {
    super(inputRequiredMessage(details));
    this.name = "InputRequiredError";
    this.prompt = details.prompt;
    this.flag = details.flag;
    this.choices = details.choices;
    this.usage = details.usage;
    this.cwd = details.cwd;
  }
}

/** The person cancelled a prompt (Ctrl-C or Escape). */
export class PromptCancelledError extends Error {
  constructor() {
    super(CANCELLED_MESSAGE);
    this.name = "PromptCancelledError";
  }
}
