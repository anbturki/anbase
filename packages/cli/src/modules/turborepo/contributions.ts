import {
  ENV_TASKS,
  type EnvTask,
  type Module,
  type TaskEnvVar,
} from "@anbase/scaffold";

export type { TaskEnvVar } from "@anbase/scaffold";

/** The tasks the generated turbo.json declares, in file order. */
export const TURBO_TASKS = ENV_TASKS;

export type TurboTask = EnvTask;

export function isTurboTask(value: unknown): value is TurboTask {
  return TURBO_TASKS.some((task) => task === value);
}

export const TURBO_TASK: { readonly [K in TurboTask]: K } = {
  build: "build",
  dev: "dev",
  typecheck: "typecheck",
  test: "test",
};

/**
 * A task's variable lists: `env` values are hashed into its cache key,
 * `passThroughEnv` values reach it unhashed.
 */
export const TURBO_ENV_FIELDS = ["env", "passThroughEnv"] as const;

export type TurboEnvField = (typeof TURBO_ENV_FIELDS)[number];

export const TURBO_ENV_FIELD = {
  hashed: "env",
  credential: "passThroughEnv",
} as const satisfies Record<string, TurboEnvField>;

/** The same two lists at the top level, for every task. */
export const TURBO_GLOBAL_ENV_FIELDS = [
  "globalEnv",
  "globalPassThroughEnv",
] as const;

export type TurboGlobalEnvField = (typeof TURBO_GLOBAL_ENV_FIELDS)[number];

export const TURBO_GLOBAL_ENV_FIELD = {
  hashed: "globalEnv",
  credential: "globalPassThroughEnv",
} as const satisfies Record<string, TurboGlobalEnvField>;

export function envField(credential: boolean): TurboEnvField {
  if (credential) return TURBO_ENV_FIELD.credential;
  return TURBO_ENV_FIELD.hashed;
}

/**
 * A variable and the turbo tasks that read it. A module declares only the
 * generated tasks (`TaskEnvVar`); the project may name any task its
 * turbo.json has.
 */
export interface EnvDeclaration {
  readonly name: string;
  readonly tasks: readonly string[];
  readonly credential: boolean;
}

export type ModuleTaskEnv = NonNullable<Module["taskEnv"]>;

/** A module that declares `taskEnv`, as `turborepo` reads it. */
export interface TaskEnvSource {
  readonly id: string;
  readonly taskEnv: ModuleTaskEnv;
}

export type TurboTaskEnv = Partial<Record<TurboEnvField, readonly string[]>>;

export type TurboTaskEnvs = Readonly<Record<string, TurboTaskEnv>>;

/**
 * A record keyed by names from a project's answers or turbo.json, with no
 * prototype: a task named `__proto__` or `constructor` is an ordinary key.
 */
export function dict<T>(): Record<string, T> {
  return Object.create(null);
}

/** `record[key]` when it is the record's own entry, never an inherited one. */
export function ownEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  if (!Object.hasOwn(record, key)) return undefined;
  return record[key];
}

/** Declarations grouped per task, each list in declaration order. */
export function taskEnvsOf(
  declarations: readonly EnvDeclaration[],
): TurboTaskEnvs {
  const envs = dict<Record<TurboEnvField, string[]>>();
  for (const { name, tasks, credential } of declarations) {
    for (const task of tasks) {
      const lists = ownEntry(envs, task) ?? { env: [], passThroughEnv: [] };
      lists[envField(credential)].push(name);
      envs[task] = lists;
    }
  }
  return envs;
}

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function isValidVar(value: unknown): value is TaskEnvVar {
  if (typeof value !== "object" || value === null) return false;
  const hasFields =
    "name" in value && "tasks" in value && "credential" in value;
  if (!hasFields) return false;
  const { name, tasks, credential } = value;
  const named = typeof name === "string" && VARIABLE_NAME.test(name);
  const tasked =
    Array.isArray(tasks) && tasks.length > 0 && tasks.every(isTurboTask);
  return named && tasked && typeof credential === "boolean";
}

// A registered module's declarations are checked like an answer: a bad one
// would otherwise land in turbo.json or fail far from its cause.
function checkedVars(id: string, vars: readonly unknown[]): TaskEnvVar[] {
  const valid = vars.filter(isValidVar);
  const invalid = vars.find((value) => !isValidVar(value));
  if (invalid === undefined) return valid;
  throw new Error(
    `${id}: taskEnv declared ${JSON.stringify(invalid)}; each entry needs a variable name (letters, digits, _), tasks from ${TURBO_TASKS.join(", ")} and a boolean credential.`,
  );
}

/** Every module in `modules` that declares `taskEnv`, in their order. */
export function taskEnvSources(modules: readonly Module[]): TaskEnvSource[] {
  const sources: TaskEnvSource[] = [];
  for (const module of modules) {
    const declared = module.taskEnv;
    if (!declared) continue;
    sources.push({
      id: module.id,
      taskEnv: (answers, ctx) =>
        checkedVars(module.id, declared.call(module, answers, ctx)),
    });
  }
  return sources;
}
