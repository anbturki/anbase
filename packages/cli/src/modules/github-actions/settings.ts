import type { Answers } from "@anbase/scaffold";
import {
  DERIVED,
  GITHUB_ACTIONS_DEFAULTS,
  RETENTION_RANGE,
  type TextAnswer,
  TIMEOUT_RANGE,
} from "./answers";
import {
  APPLY_MODES,
  type ApplyMode,
  CHECK_SCRIPTS,
  type CheckScript,
  CI_PROVIDERS,
  type CiProvider,
  JOB_SCOPE_SEPARATOR,
  type JobKind,
  NONE,
  WORKFLOW,
  WORKFLOW_KINDS,
  type WorkflowKind,
} from "./constants";
import {
  type Derivable,
  environmentNames,
  gate,
  isMember,
  list,
  pairs,
  type Renames,
  refuse,
  renames,
  reviewers,
  type Scoped,
  type ScopedName,
  scoped,
  scopedNames,
  text,
  unique,
  workerValues,
} from "./settings-parse";
import type { WorkerValue } from "./worker-values";

export {
  type Derivable,
  type Renames,
  renamed,
  type Scoped,
  type ScopedName,
  scopedName,
} from "./settings-parse";

/** A per-job setting: `byKey` holds `<job>` and `deploy.<env>` entries. */
export interface JobSettings<T> {
  readonly fallback: T;
  readonly byKey: ReadonlyMap<string, T>;
}

export interface ActionsSettings {
  readonly provider: CiProvider;
  readonly workflows: Derivable<WorkflowKind>;
  readonly fileNames: Readonly<Record<WorkflowKind, string>>;
  readonly branches: readonly string[];
  readonly deployBranch: string;
  readonly applyBranch: string;
  readonly runners: JobSettings<string>;
  readonly timeouts: JobSettings<number>;
  /** undefined: the packageManager in package.json. */
  readonly bunVersion: string | undefined;
  readonly terraformVersion: string;
  readonly tofuVersion: string;
  readonly actionlint: boolean;
  readonly applyMode: ApplyMode;
  readonly planRetentionDays: number;
  readonly checks: Derivable<CheckScript>;
  /** undefined: derived from db and terraform. */
  readonly postgresImage: string | undefined;
  readonly deployEnvironments: Derivable<string>;
  readonly deployOnPush: Derivable<string>;
  /** null: that environment has no gate. */
  readonly deployGate: Scoped<string | null>;
  readonly deployEnvironment: Scoped<string>;
  readonly applyEnvironment: Scoped<string>;
  readonly deployReviewers: Scoped<readonly string[]>;
  readonly applyReviewers: Scoped<readonly string[]>;
  readonly deployVariables: Derivable<ScopedName>;
  readonly deploySecrets: readonly ScopedName[];
  readonly migrate: Scoped<boolean>;
  readonly secretPrefix: string;
  readonly secretNames: Renames;
  readonly variableNames: Renames;
  readonly registryTokenSecrets: ReadonlyMap<string, string>;
  /** undefined: the CI provider's own path. */
  readonly setupScript: string | undefined;
  /** ci's checks job environment, by name. */
  readonly ciEnv: ReadonlyMap<string, string>;
  readonly deployWorkerVars: readonly WorkerValue[];
  readonly deployWorkerSecrets: readonly WorkerValue[];
  readonly driftCheck: boolean;
  readonly planPaths: readonly string[];
  /** The project's directory from the repository root; undefined: it is the root. */
  readonly projectPath: string | undefined;
}

const BOOLEANS: Readonly<Record<string, boolean>> = {
  true: true,
  false: false,
};

/** `migrate` was a boolean before it took <env>:<bool> overrides, so a recorded boolean is still read. */
function migrate(answers: Answers): Scoped<boolean> {
  const recorded = answers.migrate;
  if (typeof recorded === "boolean") {
    return { fallback: recorded, own: new Map() };
  }
  const values = scoped("migrate", answers);
  const own = new Map<string, boolean>();
  for (const [environment, value] of values.own) {
    own.set(environment, BOOLEANS[value] ?? true);
  }
  const fallback =
    values.fallback === undefined ? true : (BOOLEANS[values.fallback] ?? true);
  return { fallback, own };
}

function flag(answers: Answers, key: "actionlint" | "driftCheck"): boolean {
  const value = answers[key] ?? GITHUB_ACTIONS_DEFAULTS[key];
  if (typeof value !== "boolean") {
    refuse(key, `must be true or false, not ${String(value)}.`);
  }
  return value;
}

function integerIn(
  key: string,
  value: unknown,
  range: { readonly min: number; readonly max: number },
): number {
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= range.min &&
    value <= range.max;
  if (!valid) {
    refuse(
      key,
      `must be an integer from ${range.min} to ${range.max}, not ${String(value)}.`,
    );
  }
  return value;
}

function minutes(key: string, value: unknown): number {
  return integerIn(key, value, TIMEOUT_RANGE);
}

function applyMode(answers: Answers): ApplyMode {
  const value = answers.applyMode ?? GITHUB_ACTIONS_DEFAULTS.applyMode;
  const found = APPLY_MODES.find((mode) => mode === value);
  if (found === undefined) {
    refuse(
      "applyMode",
      `must be one of ${APPLY_MODES.join(", ")}, not ${String(value)}.`,
    );
  }
  return found;
}

function provider(answers: Answers): CiProvider {
  const value = answers.provider ?? GITHUB_ACTIONS_DEFAULTS.provider;
  const found = CI_PROVIDERS.find((candidate) => candidate === value);
  if (found === undefined) {
    refuse(
      "provider",
      `must be one of ${CI_PROVIDERS.join(", ")}, not ${String(value)}.`,
    );
  }
  return found;
}

function jobSettings<T>(
  key: "jobRunners" | "jobTimeouts",
  answers: Answers,
  fallback: T,
  parse: (value: string, job: string) => T,
): JobSettings<T> {
  const byKey = new Map<string, T>();
  for (const [job, value] of pairs(key, text(answers, key))) {
    byKey.set(job, parse(value, job));
  }
  return { fallback, byKey };
}

/** A job's setting: `deploy.<env>` first, then the job kind, then the fallback. */
export function jobValue<T>(
  settings: JobSettings<T>,
  job: JobKind,
  environment?: string,
): T {
  const byJob = settings.byKey.get(job) ?? settings.fallback;
  if (environment === undefined) return byJob;
  return (
    settings.byKey.get(`${job}${JOB_SCOPE_SEPARATOR}${environment}`) ?? byJob
  );
}

export function scopedValue<T>(
  values: Scoped<T>,
  environment: string,
): T | undefined {
  if (values.own.has(environment)) return values.own.get(environment);
  return values.fallback;
}

function derivable(key: TextAnswer, answers: Answers): Derivable<string> {
  const value = text(answers, key);
  if (value === DERIVED) return undefined;
  if (value === NONE) return [];
  return unique(key, list(value));
}

function fileNames(answers: Answers): Record<WorkflowKind, string> {
  const prefix = text(answers, "workflowPrefix");
  const overrides = pairs("workflowNames", text(answers, "workflowNames"));
  const name = (kind: WorkflowKind) =>
    overrides.get(kind) ?? `${prefix}${kind}`;
  const names = {
    [WORKFLOW.ci]: name(WORKFLOW.ci),
    [WORKFLOW.tfPlan]: name(WORKFLOW.tfPlan),
    [WORKFLOW.tfApply]: name(WORKFLOW.tfApply),
    [WORKFLOW.deploy]: name(WORKFLOW.deploy),
  } satisfies Record<WorkflowKind, string>;
  unique("workflowNames", Object.values(names));
  return names;
}

function orUndefined(value: string): string | undefined {
  return value === "" ? undefined : value;
}

/** Answers come back untyped from the manifest, so each is checked here. */
export function resolveActionsSettings(answers: Answers): ActionsSettings {
  const workflows = derivable("workflows", answers);
  const checks = derivable("checks", answers);
  const branches = unique("branches", list(text(answers, "branches")));
  const [firstBranch = ""] = branches;
  const timeoutFallback = minutes(
    "timeoutMinutes",
    answers.timeoutMinutes ?? GITHUB_ACTIONS_DEFAULTS.timeoutMinutes,
  );
  return {
    provider: provider(answers),
    workflows: workflows?.filter(isMember(WORKFLOW_KINDS)),
    fileNames: fileNames(answers),
    branches,
    deployBranch: orUndefined(text(answers, "deployBranch")) ?? firstBranch,
    applyBranch: orUndefined(text(answers, "applyBranch")) ?? firstBranch,
    runners: jobSettings(
      "jobRunners",
      answers,
      text(answers, "runner"),
      (value) => value,
    ),
    timeouts: jobSettings(
      "jobTimeouts",
      answers,
      timeoutFallback,
      (value, job) => minutes(`jobTimeouts ${job}`, Number(value)),
    ),
    bunVersion: orUndefined(text(answers, "bunVersion")),
    terraformVersion: text(answers, "terraformVersion"),
    tofuVersion: text(answers, "tofuVersion"),
    actionlint: flag(answers, "actionlint"),
    applyMode: applyMode(answers),
    planRetentionDays: integerIn(
      "planRetentionDays",
      answers.planRetentionDays ?? GITHUB_ACTIONS_DEFAULTS.planRetentionDays,
      RETENTION_RANGE,
    ),
    checks: checks?.filter(isMember(CHECK_SCRIPTS)),
    postgresImage: orUndefined(text(answers, "postgresImage")),
    deployEnvironments: derivable("deployEnvironments", answers),
    deployOnPush: derivable("deployOnPush", answers),
    deployGate: gate(answers),
    deployEnvironment: environmentNames("deployEnvironment", answers),
    applyEnvironment: environmentNames("applyEnvironment", answers),
    deployReviewers: reviewers("deployReviewers", answers),
    applyReviewers: reviewers("applyReviewers", answers),
    deployVariables: scopedNames("deployVariables", answers),
    deploySecrets: scopedNames("deploySecrets", answers) ?? [],
    migrate: migrate(answers),
    secretPrefix: text(answers, "secretPrefix"),
    secretNames: renames("secretNames", answers),
    variableNames: renames("variableNames", answers),
    registryTokenSecrets: pairs(
      "registryTokenSecrets",
      text(answers, "registryTokenSecrets"),
    ),
    setupScript: orUndefined(text(answers, "setupScript")),
    ciEnv: pairs("ciEnv", text(answers, "ciEnv")),
    deployWorkerVars: workerValues("deployWorkerVars", answers),
    deployWorkerSecrets: workerValues("deployWorkerSecrets", answers),
    driftCheck: flag(answers, "driftCheck"),
    planPaths: unique("planPaths", list(text(answers, "planPaths"))),
    projectPath: orUndefined(text(answers, "projectPath")),
  };
}
