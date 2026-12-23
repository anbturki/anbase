import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import {
  DERIVED,
  GITHUB_ACTIONS_DEFAULTS,
  TEAM_PREFIX,
  TEXT_RULES,
  type TextAnswer,
} from "./answers";
import {
  DEPLOY_TARGETS,
  type DeployTarget,
  NONE,
  SCOPE_SEPARATOR,
  TARGET_SEPARATOR,
} from "./constants";
import { label } from "./refs";
import { parseWorkerValue, type WorkerValue } from "./worker-values";

/** A list answer: undefined derives it from the modules present, an empty list means none. */
export type Derivable<T> = readonly T[] | undefined;

/** A value per environment: `own` for the environments an answer names, `fallback` for the rest. */
export interface Scoped<T> {
  readonly fallback: T | undefined;
  readonly own: ReadonlyMap<string, T>;
}

/** A deploy variable or secret, for every step unless an environment or app scopes it. */
export interface ScopedName {
  readonly environment: string | undefined;
  readonly target: DeployTarget | undefined;
  readonly name: string;
}

export function refuse(key: string, reason: string): never {
  throw new AnswerError(`${label(key)} ${reason}`);
}

export function text(answers: Answers, key: TextAnswer): string {
  const value = answers[key] ?? GITHUB_ACTIONS_DEFAULTS[key];
  const { pattern, format } = TEXT_RULES[key];
  if (typeof value !== "string" || !pattern.test(value)) {
    refuse(key, `must be ${format}, not "${String(value)}".`);
  }
  return value;
}

/** Names by default name, for every job and for one environment's jobs. */
export interface Renames {
  readonly all: ReadonlyMap<string, string>;
  readonly byEnvironment: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export function renames(
  key: "secretNames" | "variableNames",
  answers: Answers,
): Renames {
  const all = new Map<string, string>();
  const byEnvironment = new Map<string, Map<string, string>>();
  for (const entry of list(text(answers, key))) {
    const parts = entry.split(SCOPE_SEPARATOR);
    const [defaultName = "", name = ""] = parts.slice(-2);
    const environment = parts.length === 3 ? parts[0] : undefined;
    const target =
      environment === undefined
        ? all
        : (byEnvironment.get(environment) ?? new Map<string, string>());
    if (target.has(defaultName)) refuse(key, `lists ${entry} twice.`);
    target.set(defaultName, name);
    if (environment !== undefined) byEnvironment.set(environment, target);
  }
  return { all, byEnvironment };
}

/** The name for one environment's jobs: its own, then every job's, then the default. */
export function renamed(
  names: Renames,
  defaultName: string,
  environment?: string,
): string | undefined {
  const own =
    environment === undefined
      ? undefined
      : names.byEnvironment.get(environment)?.get(defaultName);
  return own ?? names.all.get(defaultName);
}

export function isMember<T extends string>(values: readonly T[]) {
  return (value: string): value is T => values.some((item) => item === value);
}

export function list(value: string): string[] {
  return value === "" ? [] : value.split(",");
}

export function unique(
  key: string,
  items: readonly string[],
): readonly string[] {
  const repeated = items.find((item, index) => items.indexOf(item) !== index);
  if (repeated !== undefined) refuse(key, `lists ${repeated} twice.`);
  return items;
}

/** Splits `<scope>:<value>`; a bare value has no scope. */
export function split(entry: string): readonly [string | undefined, string] {
  const at = entry.indexOf(SCOPE_SEPARATOR);
  if (at === -1) return [undefined, entry];
  return [entry.slice(0, at), entry.slice(at + 1)];
}

/** `<key>:<value>` pairs, each key once. */
export function pairs(key: string, value: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of list(value)) {
    const [name = "", item] = split(entry);
    if (out.has(name)) refuse(key, `lists ${name} twice.`);
    out.set(name, item);
  }
  return out;
}

/** At most one bare value and one per environment. */
export function scoped(key: TextAnswer, answers: Answers): Scoped<string> {
  let fallback: string | undefined;
  const own = new Map<string, string>();
  for (const entry of list(text(answers, key))) {
    const [environment, value] = split(entry);
    if (environment === undefined) {
      if (fallback !== undefined) refuse(key, "has more than one bare value.");
      fallback = value;
      continue;
    }
    if (own.has(environment)) refuse(key, `lists ${environment} twice.`);
    own.set(environment, value);
  }
  return { fallback, own };
}

export function environmentNames(
  key: "deployEnvironment" | "applyEnvironment",
  answers: Answers,
): Scoped<string> {
  const names = scoped(key, answers);
  if (names.fallback === undefined) {
    refuse(key, "needs one bare name for the environments it does not name.");
  }
  return names;
}

export function gate(answers: Answers): Scoped<string | null> {
  const { fallback, own } = scoped("deployGateVariable", answers);
  const resolved = new Map<string, string | null>();
  for (const [environment, name] of own) {
    resolved.set(environment, name === NONE ? null : name);
  }
  return { fallback, own: resolved };
}

/** `<reviewer>`, `team:<slug>`, `<env>:<reviewer>` or `<env>:team:<slug>`. */
export function splitReviewer(entry: string): {
  environment: string | undefined;
  reviewer: string;
} {
  const [first = "", ...rest] = entry.split(SCOPE_SEPARATOR);
  const bare = !rest.length || first === TEAM_PREFIX;
  if (bare) return { environment: undefined, reviewer: entry };
  return { environment: first, reviewer: rest.join(SCOPE_SEPARATOR) };
}

export function reviewers(
  key: "deployReviewers" | "applyReviewers",
  answers: Answers,
): Scoped<readonly string[]> {
  const all: string[] = [];
  const own = new Map<string, string[]>();
  for (const entry of list(text(answers, key))) {
    const { environment, reviewer } = splitReviewer(entry);
    if (environment === undefined) {
      all.push(reviewer);
      continue;
    }
    own.set(environment, [...(own.get(environment) ?? []), reviewer]);
  }
  const resolved = new Map<string, readonly string[]>();
  for (const [environment, named] of own) {
    resolved.set(environment, unique(key, [...all, ...named]));
  }
  return { fallback: unique(key, all), own: resolved };
}

export const isTarget = isMember(DEPLOY_TARGETS);

export function scopedName(entry: string): ScopedName {
  const [scope, name] = split(entry);
  if (scope === undefined) {
    return { environment: undefined, target: undefined, name };
  }
  if (isTarget(scope)) return { environment: undefined, target: scope, name };
  const [environment = "", target] = scope.split(TARGET_SEPARATOR);
  const app = target !== undefined && isTarget(target) ? target : undefined;
  return { environment, target: app, name };
}

export function scopedNames(
  key: "deployVariables" | "deploySecrets",
  answers: Answers,
): Derivable<ScopedName> {
  const value = text(answers, key);
  if (value === DERIVED) return undefined;
  if (value === NONE) return [];
  return unique(key, list(value)).map(scopedName);
}

export function workerValues(
  key: "deployWorkerVars" | "deployWorkerSecrets",
  answers: Answers,
): WorkerValue[] {
  const values = list(text(answers, key)).map((entry) =>
    parseWorkerValue(entry, scopedName),
  );
  const ids = values.map(
    (value) => `${value.environment ?? ""}.${value.target ?? ""}:${value.name}`,
  );
  unique(key, ids);
  return values;
}
