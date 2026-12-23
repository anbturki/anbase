import type { Ctx } from "@anbase/scaffold";
import { splitEnvironments } from "./answers";
import { BACKEND_WORKERS_MODULE_ID } from "./module-id";
import { ENVIRONMENT_PATTERN } from "./name";

// A binding name becomes a property of generated objects and of the Worker's
// env, where these name Object.prototype members rather than a binding.
const RESERVED_BINDING_NAMES = [
  "__proto__",
  "constructor",
  "prototype",
] as const;

const IDENTIFIER_PART = "[A-Za-z0-9_]";

/** A binding name without anchors, for patterns that embed one. */
export const BINDING_NAME_SOURCE = `(?!(?:${RESERVED_BINDING_NAMES.join("|")})(?!${IDENTIFIER_PART}))[A-Za-z_]${IDENTIFIER_PART}*`;

/** A Worker binding's name: a JavaScript identifier that is also a valid env variable suffix. */
export const BINDING_NAME_PATTERN = new RegExp(`^${BINDING_NAME_SOURCE}$`);

export const BINDING_NAME_FORMAT = `letters, digits and underscores, not starting with a digit, and not ${RESERVED_BINDING_NAMES.join(", ")}`;

const ENVIRONMENT_SOURCE = ENVIRONMENT_PATTERN.source.slice(1, -1);

/** An empty per-environment answer: no Worker gets a value. */
export const NO_VALUES = "";

/** One value per wrangler target: the top-level Worker and each `env.<environment>`. */
export interface PerEnvironment {
  readonly topLevel: string | undefined;
  readonly environments: ReadonlyMap<string, string>;
}

/** One entry of a per-environment answer: `<value>` or `<env>:<value>`. */
export function environmentEntrySource(valueSource: string): string {
  return `(?:${ENVIRONMENT_SOURCE}:)?${valueSource}`;
}

/** An answer of `<env>:<value>` entries, plus at most one bare `<value>` for the top level. */
export function perEnvironmentPattern(valueSource: string): RegExp {
  const entry = environmentEntrySource(valueSource);
  return new RegExp(`^(?:${entry}(?:,${entry})*)?$`);
}

export function perEnvironmentFormat(value: string): string {
  return `a comma-separated list of <env>:<${value}>, plus at most one bare <${value}> for the top-level Worker, or empty for none`;
}

/** `<env>:<value>` as `[env, value]`; a bare `<value>` has no environment. */
export function splitEntry(
  entry: string,
): readonly [string | undefined, string] {
  const colon = entry.indexOf(":");
  if (colon === -1) return [undefined, entry];
  return [entry.slice(0, colon), entry.slice(colon + 1)];
}

export function parsePerEnvironment(
  label: string,
  raw: unknown,
  pattern: RegExp,
  format: string,
): PerEnvironment {
  const value = raw ?? NO_VALUES;
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`${label} must be ${format}, not "${String(raw)}".`);
  }
  let topLevel: string | undefined;
  const environments = new Map<string, string>();
  const entries = value === NO_VALUES ? [] : value.split(",");
  for (const entry of entries) {
    const [environment, item] = splitEntry(entry);
    const target = environment ?? "the top-level Worker";
    const repeated =
      environment === undefined
        ? topLevel !== undefined
        : environments.has(environment);
    if (repeated) throw new Error(`${label} lists ${target} twice.`);
    if (environment === undefined) topLevel = item;
    else environments.set(environment, item);
  }
  return { topLevel, environments };
}

export function isEmpty(values: PerEnvironment): boolean {
  return values.topLevel === undefined && !values.environments.size;
}

/**
 * The value for one target. Once any value is given every environment needs
 * one, so a Worker is never deployed without the binding its code reads.
 */
export function valueFor(
  label: string,
  values: PerEnvironment,
  environment: string | undefined,
): string | undefined {
  if (environment === undefined) return values.topLevel;
  const value = values.environments.get(environment);
  if (value === undefined && !isEmpty(values)) {
    throw new Error(
      `${label} has no entry for the ${environment} environment.`,
    );
  }
  return value;
}

// Labels are `<module>: <answer>`.
const LABEL_SEPARATOR = ": ";

function recoveryHint(
  label: string,
  owner: string,
  environment: string,
): string {
  const [module, answer] = label.split(LABEL_SEPARATOR);
  const change = `--answer ${module}.${answer}=<without ${environment}>`;
  if (module === owner) {
    return `Change both in one run: anbase add ${owner} --force --answer ${owner}.environments=<...> ${change}.`;
  }
  return `Change both in one run: anbase upgrade --answer ${owner}.environments=<...> ${change} --apply.`;
}

/** Every environment named must be one `owner` (backend-workers unless given) generates. */
export function checkKnownEnvironments(
  label: string,
  named: Iterable<string>,
  environments: readonly string[],
  owner: string = BACKEND_WORKERS_MODULE_ID,
): void {
  for (const environment of named) {
    if (!environments.includes(environment)) {
      const known = environments.length ? environments.join(", ") : "none";
      throw new Error(
        `${label} names ${environment}, which is not one of ${owner}.environments (${known}). ${recoveryHint(label, owner, environment)}`,
      );
    }
  }
}

/** Every listed environment must be one backend-workers generates, and every one it generates listed. */
export function checkEnvironments(
  label: string,
  values: PerEnvironment,
  environments: readonly string[],
): void {
  checkKnownEnvironments(label, values.environments.keys(), environments);
  for (const environment of environments) valueFor(label, values, environment);
}

/** The environments a module's answers list; none when the answer is unset or not a list. */
export function answeredEnvironments(
  answers: Readonly<Record<string, unknown>>,
): readonly string[] {
  const raw = answers.environments;
  if (typeof raw !== "string") return [];
  return splitEnvironments("environments", raw);
}

/** The environments the manifest records for `moduleId`: what its last apply generated. */
export function recordedEnvironments(
  ctx: Ctx,
  moduleId: string,
): readonly string[] {
  return answeredEnvironments(ctx.manifest.modules[moduleId]?.answers ?? {});
}

/** backend-workers' environments, or undefined while it is not applied. */
export function backendWorkerEnvironments(
  ctx: Ctx,
): readonly string[] | undefined {
  if (!ctx.manifest.modules[BACKEND_WORKERS_MODULE_ID]) return undefined;
  return recordedEnvironments(ctx, BACKEND_WORKERS_MODULE_ID);
}

/**
 * The bindings a recorded `[<env>:]<BINDING>=...` answer names that `kept`
 * does not, read leniently: a hand-edited answer must not block a rewrite
 * that drops their entries.
 */
export function releasedBindings(
  recorded: unknown,
  kept: readonly string[],
): readonly string[] {
  if (typeof recorded !== "string" || recorded === NO_VALUES) return [];
  const names = recorded.split(",").map((entry) => {
    const [, spec] = splitEntry(entry);
    return spec.split("=")[0] ?? "";
  });
  return [...new Set(names)].filter((name) => !kept.includes(name));
}
