import type * as clack from "@clack/prompts";

export type Primitive = string | number | boolean;

export type SelectOption<T extends Primitive> = Parameters<
  typeof clack.select<T>
>[0]["options"][number];

/** How a question is answered when no one can be asked. */
export interface Unattended<T> {
  /** The flag or argument that answers it, as the user types it: `--preset`, `<app-name>`. */
  flag?: string;
  /** The answer when no one can be asked. Absent: the run stops and names `flag`. */
  unattended?: T;
  /** A fixed command line that answers it, e.g. `anbase init <app-name> --preset <id>`; never built from argv. */
  usage?: string;
  /** The directory `usage` runs in: the run's own, so the step needs no shell `cd`. */
  cwd?: string;
}

export interface TextPrompt extends Unattended<string> {
  message: string;
  placeholder?: string;
  defaultValue?: string;
  validate?: (value: string) => string | undefined;
}

/** A text question whose answer is masked as it is typed. */
export interface PasswordPrompt extends Unattended<string> {
  message: string;
  validate?: (value: string) => string | undefined;
}

export interface ConfirmPrompt extends Unattended<boolean> {
  message: string;
  initialValue?: boolean;
}

export interface SelectPrompt<T extends Primitive> extends Unattended<T> {
  message: string;
  options: readonly SelectOption<T>[];
}

export interface MultiselectPrompt<T extends Primitive>
  extends Unattended<T[]> {
  message: string;
  options: readonly SelectOption<T>[];
  initialValues?: readonly T[];
  required?: boolean;
}

/** Every question and message the CLI and modules show a person. */
export interface PromptsApi {
  intro(message: string): void;
  outro(message: string): void;
  note(message: string, title?: string): void;
  text(opts: TextPrompt): Promise<string>;
  password(opts: PasswordPrompt): Promise<string>;
  confirm(opts: ConfirmPrompt): Promise<boolean>;
  select<T extends Primitive>(opts: SelectPrompt<T>): Promise<T>;
  multiselect<T extends Primitive>(opts: MultiselectPrompt<T>): Promise<T[]>;
}

/** `interactive` asks through the terminal; `non-interactive` never waits on stdin. */
export const PROMPT_MODES = ["interactive", "non-interactive"] as const;
export type PromptMode = (typeof PROMPT_MODES)[number];
export const PROMPT_MODE = {
  interactive: "interactive",
  nonInteractive: "non-interactive",
} as const satisfies Record<string, PromptMode>;
