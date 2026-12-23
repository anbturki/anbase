import { type CliErrorCode, type ExitCode, exitCodeOf } from "./codes";

/** A command to run next. Built from templates with known-safe values only, never from argv. */
export interface CliNextStep {
  command: string;
  /** Absolute directory to run it in; absent means where the CLI ran. */
  cwd?: string;
  when: string;
}

export interface CliMissingFlag {
  flag: string;
  choices?: readonly string[];
}

/** `labelled`: a red `error` label, then the message. `plain`: the whole message in red. `silent`: nothing, because the prompt already said it. */
export const HUMAN_STYLES = ["labelled", "plain", "silent"] as const;
export type HumanStyle = (typeof HUMAN_STYLES)[number];
export const HUMAN_STYLE = {
  labelled: "labelled",
  plain: "plain",
  silent: "silent",
} as const satisfies Record<string, HumanStyle>;

/** How the human reporter prints the error: the style, and text printed after it (usage). */
export interface HumanPresentation {
  style: HumanStyle;
  trailer?: string;
}

export interface CliErrorInit {
  code: CliErrorCode;
  message: string;
  param?: string;
  hint?: string;
  next?: readonly CliNextStep[];
  missing?: readonly CliMissingFlag[];
  suggestion?: string;
  human?: HumanPresentation;
  cause?: unknown;
}

const DEFAULT_PRESENTATION: HumanPresentation = {
  style: HUMAN_STYLE.labelled,
};

export class CliError extends Error {
  readonly code: CliErrorCode;
  readonly exit: ExitCode;
  readonly param?: string;
  readonly hint?: string;
  readonly next?: readonly CliNextStep[];
  readonly missing?: readonly CliMissingFlag[];
  readonly suggestion?: string;
  readonly human: HumanPresentation;

  constructor(init: CliErrorInit) {
    super(init.message, { cause: init.cause });
    this.name = "CliError";
    this.code = init.code;
    this.exit = exitCodeOf(init.code);
    this.param = init.param;
    this.hint = init.hint;
    this.next = init.next;
    this.missing = init.missing;
    this.suggestion = init.suggestion;
    this.human = init.human ?? DEFAULT_PRESENTATION;
  }
}
