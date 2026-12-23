import {
  dict,
  type EnvDeclaration,
  isTurboTask,
  ownEntry,
  type TaskEnvVar,
  TURBO_ENV_FIELD,
  TURBO_ENV_FIELDS,
  TURBO_GLOBAL_ENV_FIELD,
  TURBO_GLOBAL_ENV_FIELDS,
  TURBO_TASKS,
  type TurboTask,
  type TurboTaskEnvs,
  taskEnvsOf,
} from "./contributions";

export const TURBO_CONFIG_PATH = "turbo.json";

// turbo.json's EnvMode (node_modules/turbo/schema.json definitions.EnvMode).
export const TURBO_ENV_MODES = ["strict", "loose"] as const;

export type TurboEnvMode = (typeof TURBO_ENV_MODES)[number];

// turborepo.com/schema.json now redirects; turborepo.dev is the current host.
const SCHEMA_URL = "https://turborepo.dev/schema.json";

// turbo's own default (turborepo.dev/docs/reference/configuration#envmode),
// so it is left out of the file.
export const DEFAULT_ENV_MODE: TurboEnvMode = "strict";

type TaskConfig = Record<string, unknown>;

export type TurboConfig = Record<string, unknown>;

export interface GeneratedConfig {
  readonly $schema: string;
  readonly envMode?: TurboEnvMode;
  readonly globalEnv?: readonly string[];
  readonly globalPassThroughEnv?: readonly string[];
  /** The four generated tasks, then any other task a declaration names. */
  readonly tasks: Readonly<Record<string, TaskConfig>>;
}

const BASE_TASKS: Readonly<Record<TurboTask, TaskConfig>> = {
  build: {
    dependsOn: ["^build"],
    outputs: ["dist/**", ".next/**", "!.next/cache/**", "!.next/dev/**"],
  },
  dev: {
    cache: false,
    persistent: true,
  },
  typecheck: {
    dependsOn: ["^typecheck"],
  },
  test: {
    dependsOn: ["^build"],
  },
};

// turbo never loads .env files (turborepo.dev/docs/crafting-your-repository/
// using-environment-variables), so without these a changed .env is a cache
// hit. `.env*` is the package's own; `$TURBO_ROOT$/.env*` is the root .env
// every generated script reads through --env-file.
export const TURBO_DEFAULT_INPUT = "$TURBO_DEFAULT$";

const ENV_FILE_INPUTS = [TURBO_DEFAULT_INPUT, ".env*", "$TURBO_ROOT$/.env*"];

const INPUTS_FIELD = "inputs";

const WILDCARD = "*";

// The order a task's anbase keys are written in; the project's own follow.
const TASK_FIELD_ORDER = [
  "dependsOn",
  ...TURBO_ENV_FIELDS,
  INPUTS_FIELD,
  "outputs",
  "cache",
  "persistent",
] as const;

const SCHEMA_KEY = "$schema";
const ENV_MODE_KEY = "envMode";

const LEADING_KEYS: readonly string[] = [
  SCHEMA_KEY,
  ENV_MODE_KEY,
  ...TURBO_GLOBAL_ENV_FIELDS,
];

const TASKS_KEY = "tasks";

export interface TurboSettings {
  readonly envMode: TurboEnvMode;
  readonly globalEnv: readonly string[];
  readonly globalPassThroughEnv: readonly string[];
  /** The project's own per-task variables, declared after the modules'. */
  readonly projectEnv: readonly EnvDeclaration[];
  /** Names (or `PREFIX*`) of module variables left out. */
  readonly omitEnv: readonly string[];
  /** Names (or `PREFIX*`) of module variables passed through unhashed. */
  readonly credentialEnv: readonly string[];
  /** Whether contributing modules' variables are declared on the tasks. */
  readonly taskEnv: boolean;
  readonly envInputs: boolean;
  readonly envInputTasks: readonly TurboTask[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function union(...lists: readonly (readonly string[])[]): string[] {
  return [...new Set(lists.flat())];
}

function withList(
  target: Record<string, unknown>,
  field: string,
  values: readonly string[],
): void {
  if (values.length) target[field] = values;
}

function inOrder(task: TaskConfig): TaskConfig {
  const ordered = dict<unknown>();
  for (const field of TASK_FIELD_ORDER) {
    if (task[field] !== undefined) ordered[field] = task[field];
  }
  for (const [field, value] of Object.entries(task)) {
    if (ordered[field] === undefined) ordered[field] = value;
  }
  return ordered;
}

function baseTask(name: string): TaskConfig {
  const task = dict<unknown>();
  if (isTurboTask(name)) Object.assign(task, BASE_TASKS[name]);
  return task;
}

function takesEnvInputs(name: string, settings: TurboSettings): boolean {
  if (!settings.envInputs || !isTurboTask(name)) return false;
  return settings.envInputTasks.includes(name);
}

function generatedTask(
  name: string,
  settings: TurboSettings,
  envs: TurboTaskEnvs,
): TaskConfig {
  const task = baseTask(name);
  const declared = ownEntry(envs, name);
  const passThroughEnv = union(declared?.passThroughEnv ?? []);
  const env = union(declared?.env ?? []).filter(
    (variable) => !passThroughEnv.includes(variable),
  );
  withList(task, TURBO_ENV_FIELD.hashed, env);
  withList(task, TURBO_ENV_FIELD.credential, passThroughEnv);
  if (takesEnvInputs(name, settings)) task[INPUTS_FIELD] = ENV_FILE_INPUTS;
  return inOrder(task);
}

function matches(patterns: readonly string[], name: string): boolean {
  return patterns.some((pattern) => {
    if (!pattern.endsWith(WILDCARD)) return pattern === name;
    return name.startsWith(pattern.slice(0, -WILDCARD.length));
  });
}

function withOverrides(
  settings: TurboSettings,
  moduleVars: readonly TaskEnvVar[],
): EnvDeclaration[] {
  const kept = moduleVars.filter(
    ({ name }) => !matches(settings.omitEnv, name),
  );
  return kept.map((declared) => ({
    ...declared,
    credential:
      declared.credential || matches(settings.credentialEnv, declared.name),
  }));
}

const NEGATION = "!";

interface HashedPattern {
  readonly answer: string;
  readonly pattern: string;
}

function hashedPatterns(settings: TurboSettings): HashedPattern[] {
  const fromEnv = settings.projectEnv
    .filter(({ credential }) => !credential)
    .map(({ name }) => ({ answer: TURBO_ENV_FIELD.hashed, pattern: name }));
  const fromGlobal = settings.globalEnv.map((pattern) => ({
    answer: TURBO_GLOBAL_ENV_FIELD.hashed,
    pattern,
  }));
  return [...fromEnv, ...fromGlobal].filter(
    ({ pattern }) => !pattern.startsWith(NEGATION),
  );
}

// A credential a module declares must never join a cache key, so the
// project's hashed lists may not name it, by name or wildcard.
function refuseHashedCredentials(
  settings: TurboSettings,
  moduleDeclarations: readonly EnvDeclaration[],
): void {
  const credentials = moduleDeclarations
    .filter(({ credential }) => credential)
    .map(({ name }) => name);
  for (const { answer, pattern } of hashedPatterns(settings)) {
    const credential = credentials.find((name) => matches([pattern], name));
    if (credential === undefined) continue;
    throw new Error(
      `turborepo: ${answer} entry ${pattern} hashes ${credential}, which a module declares as a credential; list it in turborepo.passThroughEnv (or globalPassThroughEnv), or narrow the pattern, so its value stays out of the cache key.`,
    );
  }
}

/**
 * The whole turbo.json anbase writes for these settings and the variables
 * the modules declare; the project's own variables follow the modules'.
 */
export function generatedConfig(
  settings: TurboSettings,
  moduleVars: readonly TaskEnvVar[],
): GeneratedConfig {
  const fromModules = withOverrides(settings, moduleVars);
  refuseHashedCredentials(settings, fromModules);
  const envs = taskEnvsOf([...fromModules, ...settings.projectEnv]);
  const names = union(TURBO_TASKS, Object.keys(envs));
  const tasks = dict<TaskConfig>();
  for (const name of names) {
    tasks[name] = generatedTask(name, settings, envs);
  }
  const envMode =
    settings.envMode === DEFAULT_ENV_MODE ? undefined : settings.envMode;
  return {
    $schema: SCHEMA_URL,
    envMode,
    globalEnv: listOrNone(settings.globalEnv),
    globalPassThroughEnv: listOrNone(settings.globalPassThroughEnv),
    tasks,
  };
}

export interface FreshConfig {
  readonly config: GeneratedConfig;
  /** Tasks a declaration names that anbase does not create, so it left them out. */
  readonly missingTasks: readonly string[];
}

/**
 * The turbo.json of the project a render renders: its current file and the
 * render its last upgrade stored. Undefined outside a render of a project
 * that has one.
 */
export interface ProjectTurbo {
  readonly current: TurboConfig;
  readonly base?: TurboConfig;
}

function tasksOf(config: TurboConfig | undefined): Record<string, unknown> {
  const tasks = config?.[TASKS_KEY];
  return isRecord(tasks) ? tasks : dict<unknown>();
}

/**
 * The file anbase creates: its four tasks, never one only a declaration
 * names. Rendering a project that has such a task (`anbase upgrade`), that
 * task is rendered as the project has it with anbase's entries merged in,
 * against the stored render, so the upgrade writes and retires them.
 */
export function freshConfig(
  generated: GeneratedConfig,
  project?: ProjectTurbo,
): FreshConfig {
  const tasks = dict<TaskConfig>();
  const missingTasks: string[] = [];
  const projectTasks = tasksOf(project?.current);
  const baseTasks = tasksOf(project?.base);
  const names = union(Object.keys(generated.tasks), Object.keys(baseTasks));
  for (const name of names) {
    const next = ownEntry(generated.tasks, name) ?? dict<unknown>();
    if (isTurboTask(name)) {
      tasks[name] = next;
      continue;
    }
    const own = ownEntry(projectTasks, name);
    if (isRecord(own)) {
      const previous = ownEntry(baseTasks, name);
      const stored = isRecord(previous) ? previous : dict<unknown>();
      tasks[name] = mergedTask(own, next, stored).task;
    } else if (hasManagedEntries(next)) {
      missingTasks.push(name);
    }
  }
  return { config: { ...generated, tasks }, missingTasks };
}

function retired(
  previous: readonly string[],
  next: readonly string[],
): Set<string> {
  return new Set(previous.filter((name) => !next.includes(name)));
}

function mergedList(
  current: unknown,
  next: readonly string[],
  previous: readonly string[],
): string[] {
  const gone = retired(previous, next);
  const kept = stringList(current).filter((name) => !gone.has(name));
  return union(next, kept);
}

// `$TURBO_DEFAULT$` stays while the project's own inputs remain, since
// dropping it would narrow them; alone, it is turbo's default and goes.
function mergedInputs(
  current: readonly string[],
  next: readonly string[],
  previous: readonly string[],
): string[] {
  const gone = retired(previous, next);
  gone.delete(TURBO_DEFAULT_INPUT);
  const merged = union(
    current.filter((input) => !gone.has(input)),
    next,
  );
  const onlyDefault = merged.length === 1 && merged[0] === TURBO_DEFAULT_INPUT;
  if (onlyDefault && previous.length && !next.length) return [];
  return merged;
}

// A project's inputs without `$TURBO_DEFAULT$` list every file the task
// reads; adding anbase's would widen them back to the whole package.
function isNarrowed(inputs: readonly string[]): boolean {
  return inputs.length > 0 && !inputs.includes(TURBO_DEFAULT_INPUT);
}

function listOrNone(values: readonly string[]): readonly string[] | undefined {
  if (!values.length) return undefined;
  return values;
}

function rankIn(order: readonly string[], key: string): number {
  const index = order.indexOf(key);
  if (index === -1) return order.length;
  return index;
}

/**
 * `target` with `field` set to `value` (removed when undefined). An existing
 * field keeps its place; a new one goes before the first key `order` ranks
 * after it, so either apply order writes the same file.
 */
function placed(
  target: Record<string, unknown>,
  field: string,
  value: unknown,
  order: readonly string[],
): Record<string, unknown> {
  if (value === undefined) {
    const rest = Object.assign(dict<unknown>(), target);
    delete rest[field];
    return rest;
  }
  if (Object.hasOwn(target, field)) {
    return Object.assign(dict<unknown>(), target, { [field]: value });
  }
  const rank = rankIn(order, field);
  const result = dict<unknown>();
  for (const [key, existing] of Object.entries(target)) {
    const isAfterField = rankIn(order, key) > rank;
    if (isAfterField && !(field in result)) result[field] = value;
    result[key] = existing;
  }
  if (!(field in result)) result[field] = value;
  return result;
}

interface TaskMerge {
  readonly task: TaskConfig;
  readonly narrowed: boolean;
}

// Only anbase's managed fields change; every other key is the project's.
function mergedTask(
  current: TaskConfig,
  generated: TaskConfig,
  previous: TaskConfig,
): TaskMerge {
  let task = current;
  const credentials = stringList(generated[TURBO_ENV_FIELD.credential]);
  for (const field of TURBO_ENV_FIELDS) {
    const merged = mergedList(
      current[field],
      stringList(generated[field]),
      stringList(previous[field]),
    );
    const listed =
      field === TURBO_ENV_FIELD.hashed
        ? merged.filter((name) => !credentials.includes(name))
        : merged;
    task = placed(task, field, listOrNone(listed), TASK_FIELD_ORDER);
  }
  const own = stringList(current[INPUTS_FIELD]);
  const next = stringList(generated[INPUTS_FIELD]);
  const narrowed = isNarrowed(own);
  if (!narrowed) {
    const merged = mergedInputs(own, next, stringList(previous[INPUTS_FIELD]));
    task = placed(task, INPUTS_FIELD, listOrNone(merged), TASK_FIELD_ORDER);
  }
  return { task, narrowed: narrowed && next.length > 0 };
}

function hasManagedEntries(task: TaskConfig): boolean {
  const fields = [...TURBO_ENV_FIELDS, INPUTS_FIELD];
  return fields.some((field) => stringList(task[field]).length > 0);
}

export interface TurboMerge {
  readonly config: TurboConfig;
  /** Tasks whose own inputs leave out `$TURBO_DEFAULT$`, so anbase's were not added. */
  readonly narrowedTasks: readonly string[];
  /** Tasks the file does not declare, so anbase's entries for them were not added. */
  readonly missingTasks: readonly string[];
}

// A non-default answer is written; otherwise the project's value stays,
// unless it is the non-default one anbase wrote last time.
function mergedEnvMode(
  current: unknown,
  generated: GeneratedConfig,
  previous: GeneratedConfig | undefined,
): unknown {
  if (generated.envMode !== undefined) return generated.envMode;
  const anbaseWroteIt =
    previous?.envMode !== undefined && current === previous.envMode;
  if (anbaseWroteIt) return undefined;
  return current;
}

/**
 * Writes anbase's managed entries (envMode, globalPassThroughEnv, and each
 * task's env, passThroughEnv and inputs) into an existing turbo.json. Every
 * other key, `$schema` and the tasks' own keys included, is the project's:
 * a task the file lacks is not added. `previous` is what anbase generated
 * last time, when known: entries it held that `generated` no longer does are
 * removed; without it nothing is.
 */
export function mergedConfig(
  current: TurboConfig,
  generated: GeneratedConfig,
  previous?: GeneratedConfig,
): TurboMerge {
  const envMode = mergedEnvMode(current[ENV_MODE_KEY], generated, previous);
  let config = placed(current, ENV_MODE_KEY, envMode, LEADING_KEYS);
  for (const key of TURBO_GLOBAL_ENV_FIELDS) {
    const merged = mergedList(
      current[key],
      generated[key] ?? [],
      previous?.[key] ?? [],
    );
    config = placed(config, key, listOrNone(merged), LEADING_KEYS);
  }
  const tasks = Object.assign(dict<unknown>(), tasksOf(current));
  const narrowedTasks: string[] = [];
  const missingTasks: string[] = [];
  const names = union(
    TURBO_TASKS,
    Object.keys(generated.tasks),
    Object.keys(previous?.tasks ?? {}),
  );
  for (const name of names) {
    const own = ownEntry(tasks, name);
    const next = ownEntry(generated.tasks, name) ?? dict<unknown>();
    if (!isRecord(own)) {
      if (hasManagedEntries(next)) missingTasks.push(name);
      continue;
    }
    const stored = previous ? ownEntry(previous.tasks, name) : undefined;
    const merge = mergedTask(own, next, stored ?? dict<unknown>());
    tasks[name] = merge.task;
    if (merge.narrowed) narrowedTasks.push(name);
  }
  if (isRecord(current[TASKS_KEY])) config[TASKS_KEY] = tasks;
  return { config, narrowedTasks, missingTasks };
}

/** The parsed file, or undefined when it is not a JSON object (turbo.json may hold comments). */
export function parseConfig(source: string): TurboConfig | undefined {
  try {
    const parsed: unknown = JSON.parse(source);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function serializeConfig(config: TurboConfig | GeneratedConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}
