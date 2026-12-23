import type { Answers } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import {
  DEFAULT_ENV_MODE,
  TURBO_ENV_MODES,
  type TurboEnvMode,
  type TurboSettings,
} from "./config";
import {
  type EnvDeclaration,
  envField,
  isTurboTask,
  TURBO_TASKS,
  type TurboEnvField,
  type TurboGlobalEnvField,
  type TurboTask,
} from "./contributions";

export interface TurborepoAnswers extends Record<string, unknown> {
  envMode?: TurboEnvMode;
  globalEnv?: string;
  globalPassThroughEnv?: string;
  env?: string;
  passThroughEnv?: string;
  omitEnv?: string;
  credentialEnv?: string;
  taskEnv?: boolean;
  envInputs?: boolean;
  envInputTasks?: TurboTask[];
}

const DEFAULT_ENV_INPUT_TASKS: readonly TurboTask[] = ["build", "test"];

const TURBOREPO_DEFAULTS = {
  envMode: DEFAULT_ENV_MODE,
  globalEnv: "",
  globalPassThroughEnv: "",
  env: "",
  passThroughEnv: "",
  omitEnv: "",
  credentialEnv: "",
  taskEnv: true,
  envInputs: true,
  envInputTasks: DEFAULT_ENV_INPUT_TASKS,
} as const;

// turbo's env wildcard syntax (turborepo.dev/docs/reference/configuration, task env):
// a name, a `PREFIX*`, `*`, each optionally negated with `!`. turbo 2.11.3
// honours `!` in a task's passThroughEnv too (crates/turborepo-env/src/lib.rs,
// pass_through_env_from_parts subtracts its exclusions).
const ENV_NAME = String.raw`!?(?:\*|[A-Za-z_][A-Za-z0-9_]*\*?)`;

const ENV_NAMES_PATTERN = new RegExp(`^(?:${ENV_NAME}(?:,${ENV_NAME})*)?$`);

const ENV_NAMES_FORMAT =
  "a comma-separated list of variable names, each optionally ending in * or starting with !, or empty for none";

// Matched against the names modules declare, where a negation means nothing.
const OVERRIDE_NAME = String.raw`[A-Za-z_][A-Za-z0-9_]*\*?`;

const OVERRIDE_NAMES_PATTERN = new RegExp(
  `^(?:${OVERRIDE_NAME}(?:,${OVERRIDE_NAME})*)?$`,
);

const OVERRIDE_NAMES_FORMAT =
  "a comma-separated list of variable names, each optionally ending in * to match a prefix, or empty for none";

const LIST_SEPARATOR = ",";

const TASK_SEPARATOR = ":";

// Any task a turbo.json can hold: a script name, `<package>#<task>` or `//#<task>`.
const TASK_NAME = "[A-Za-z0-9_.@/#:-]+";

// Object.prototype's own names (`constructor`, `__proto__`, `toString`, ...):
// the records are prototype-free anyway, but such a task is refused so no
// lookup elsewhere can reach an inherited value through it.
const RESERVED_TASK_NAMES = [
  ...Object.getOwnPropertyNames(Object.prototype),
  "prototype",
];

const NOT_RESERVED = `(?!(?:${RESERVED_TASK_NAMES.join("|")})${TASK_SEPARATOR})`;

const TASK_ENV_ENTRY = `${NOT_RESERVED}${TASK_NAME}${TASK_SEPARATOR}${ENV_NAME}`;

const TASK_ENV_PATTERN = new RegExp(
  `^(?:${TASK_ENV_ENTRY}(?:,${TASK_ENV_ENTRY})*)?$`,
);

const TASK_ENV_FORMAT =
  "a comma-separated list of <task>:<name> entries, <task> a task in turbo.json (not constructor, __proto__ or another Object.prototype name) and <name> a variable name, optionally ending in * or starting with !, or empty for none";

const OVERRIDES = ["omitEnv", "credentialEnv"] as const;

type Override = (typeof OVERRIDES)[number];

type ListAnswer = TurboGlobalEnvField | TurboEnvField | Override;

export const turborepoAnswerSpecs: AnswerSpecs = {
  envMode: {
    kind: "choice",
    values: TURBO_ENV_MODES,
    description: `turbo's envMode: strict passes a task only the variables turbo.json declares, loose passes every one (default: ${TURBOREPO_DEFAULTS.envMode}, left out of the file). A value already in the project's turbo.json is kept unless this is set to a non-default value.`,
    default: TURBOREPO_DEFAULTS.envMode,
  },
  globalEnv: {
    kind: "text",
    pattern: ENV_NAMES_PATTERN,
    format: ENV_NAMES_FORMAT,
    description:
      "The project's own variables every task receives, hashed into every task's cache key, comma-separated; the variables modules read are declared without them (default: none).",
    default: TURBOREPO_DEFAULTS.globalEnv,
  },
  globalPassThroughEnv: {
    kind: "text",
    pattern: ENV_NAMES_PATTERN,
    format: ENV_NAMES_FORMAT,
    description:
      "Variables every task receives without them joining the cache key, comma-separated (default: none).",
    default: TURBOREPO_DEFAULTS.globalPassThroughEnv,
  },
  env: {
    kind: "text",
    pattern: TASK_ENV_PATTERN,
    format: TASK_ENV_FORMAT,
    description:
      "The project's own variables one task reads, hashed into its cache key, as <task>:<name> entries (e.g. test:PAGE_CURSOR_KEY,build:FEATURE_FLAGS); added after the variables modules declare (default: none).",
    default: TURBOREPO_DEFAULTS.env,
  },
  passThroughEnv: {
    kind: "text",
    pattern: TASK_ENV_PATTERN,
    format: TASK_ENV_FORMAT,
    description:
      "The project's own credentials one task reads, passed through unhashed, as <task>:<name> entries (e.g. test:PAYMENT_API_KEY); added after the variables modules declare (default: none).",
    default: TURBOREPO_DEFAULTS.passThroughEnv,
  },
  omitEnv: {
    kind: "text",
    pattern: OVERRIDE_NAMES_PATTERN,
    format: OVERRIDE_NAMES_FORMAT,
    description:
      "Variables the modules declare that turbo.json should leave out, comma-separated; NAME* matches a prefix (default: none).",
    default: TURBOREPO_DEFAULTS.omitEnv,
  },
  credentialEnv: {
    kind: "text",
    pattern: OVERRIDE_NAMES_PATTERN,
    format: OVERRIDE_NAMES_FORMAT,
    description:
      "Variables the modules declare in env that go in passThroughEnv (unhashed) instead, comma-separated; NAME* matches a prefix (default: none).",
    default: TURBOREPO_DEFAULTS.credentialEnv,
  },
  taskEnv: {
    kind: "boolean",
    description:
      "Declare the variables the applied modules read on the tasks that need them; false declares none. The project's own globalEnv, env and passThroughEnv are written either way (default: true).",
    default: TURBOREPO_DEFAULTS.taskEnv,
  },
  envInputs: {
    kind: "boolean",
    description:
      "Add the package's and the root's .env* files to the envInputTasks' inputs, since turbo loads neither and a changed value would otherwise be a cache hit (default: true).",
    default: TURBOREPO_DEFAULTS.envInputs,
  },
  envInputTasks: {
    kind: "choices",
    values: TURBO_TASKS,
    description: `Tasks whose inputs gain the .env* files while envInputs is on (default: ${DEFAULT_ENV_INPUT_TASKS.join(",")}).`,
    default: TURBOREPO_DEFAULTS.envInputTasks,
  },
};

function isEnvMode(value: unknown): value is TurboEnvMode {
  return TURBO_ENV_MODES.some((mode) => mode === value);
}

function envMode(raw: unknown): TurboEnvMode {
  const value = raw ?? TURBOREPO_DEFAULTS.envMode;
  if (!isEnvMode(value)) {
    throw new Error(
      `turborepo: envMode must be one of ${TURBO_ENV_MODES.join(", ")}, not ${String(value)}.`,
    );
  }
  return value;
}

function listAnswer(
  key: ListAnswer,
  raw: unknown,
  pattern: RegExp,
  format: string,
): readonly string[] {
  const value = raw ?? TURBOREPO_DEFAULTS[key];
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(
      `turborepo: ${key} must be ${format}, not ${String(value)}.`,
    );
  }
  if (value === "") return [];
  return value.split(LIST_SEPARATOR);
}

function globalNames(
  key: TurboGlobalEnvField,
  answers: Answers,
): readonly string[] {
  return listAnswer(key, answers[key], ENV_NAMES_PATTERN, ENV_NAMES_FORMAT);
}

function overrideNames(key: Override, answers: Answers): readonly string[] {
  return listAnswer(
    key,
    answers[key],
    OVERRIDE_NAMES_PATTERN,
    OVERRIDE_NAMES_FORMAT,
  );
}

function entryOf(task: string, name: string): string {
  return `${task}${TASK_SEPARATOR}${name}`;
}

function projectDeclaration(
  entry: string,
  credential: boolean,
): EnvDeclaration {
  const at = entry.lastIndexOf(TASK_SEPARATOR);
  const task = entry.slice(0, at);
  return { name: entry.slice(at + 1), tasks: [task], credential };
}

function refuseBothLists(declarations: readonly EnvDeclaration[]): void {
  const entries = (credential: boolean) =>
    declarations
      .filter((declaration) => declaration.credential === credential)
      .flatMap(({ name, tasks }) => tasks.map((task) => entryOf(task, name)));
  const hashed = new Set(entries(false));
  const twice = entries(true).find((entry) => hashed.has(entry));
  if (twice === undefined) return;
  throw new Error(
    `turborepo: ${twice} is in both env and passThroughEnv; keep it in passThroughEnv if it is a credential, else in env.`,
  );
}

function projectEnv(answers: Answers): readonly EnvDeclaration[] {
  const declarations: EnvDeclaration[] = [];
  for (const credential of [false, true]) {
    const field = envField(credential);
    const entries = listAnswer(
      field,
      answers[field],
      TASK_ENV_PATTERN,
      TASK_ENV_FORMAT,
    );
    for (const entry of entries) {
      declarations.push(projectDeclaration(entry, credential));
    }
  }
  refuseBothLists(declarations);
  return declarations;
}

const FLAG_ANSWERS = ["taskEnv", "envInputs"] as const;

type FlagAnswer = (typeof FLAG_ANSWERS)[number];

function flag(key: FlagAnswer, raw: unknown): boolean {
  const value = raw ?? TURBOREPO_DEFAULTS[key];
  if (typeof value !== "boolean") {
    throw new Error(
      `turborepo: ${key} must be true or false, not ${String(value)}.`,
    );
  }
  return value;
}

function envInputTasks(raw: unknown): readonly TurboTask[] {
  const value = raw ?? TURBOREPO_DEFAULTS.envInputTasks;
  const valid =
    Array.isArray(value) && value.length > 0 && value.every(isTurboTask);
  if (!valid) {
    throw new Error(
      `turborepo: envInputTasks must be a non-empty list of ${TURBO_TASKS.join(", ")}, not ${String(value)}.`,
    );
  }
  return value;
}

/** Every answer checked; a manifest written before they existed gets the defaults. */
export function resolveTurboSettings(answers: Answers): TurboSettings {
  return {
    envMode: envMode(answers.envMode),
    globalEnv: globalNames("globalEnv", answers),
    globalPassThroughEnv: globalNames("globalPassThroughEnv", answers),
    projectEnv: projectEnv(answers),
    omitEnv: overrideNames("omitEnv", answers),
    credentialEnv: overrideNames("credentialEnv", answers),
    taskEnv: flag("taskEnv", answers.taskEnv),
    envInputs: flag("envInputs", answers.envInputs),
    envInputTasks: envInputTasks(answers.envInputTasks),
  };
}
