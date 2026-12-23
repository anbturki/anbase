import type { AnswerSpecs, RecordedBefore } from "../../answers";
import {
  checkKnownEnvironments,
  type PerEnvironment,
  parsePerEnvironment,
  perEnvironmentFormat,
  perEnvironmentPattern,
} from "./per-environment";

/** The answers every Workers target takes for Workers Logs. */
export const OBSERVABILITY_ANSWER = {
  enabled: "observability",
  sampling: "observabilitySampling",
} as const;

export interface ObservabilityAnswers {
  [OBSERVABILITY_ANSWER.enabled]?: string;
  [OBSERVABILITY_ANSWER.sampling]?: string;
}

/**
 * wrangler's `observability` fields anbase writes (config-schema.json
 * `Observability`). No rate answered leaves the key out, so the project's
 * own rate is kept.
 */
interface WranglerObservability {
  readonly enabled: boolean;
  readonly head_sampling_rate?: number;
}

export interface ObservabilitySettings {
  readonly topLevel: WranglerObservability;
  /** Only the environments whose answers override the top level. */
  readonly environments: ReadonlyMap<string, WranglerObservability>;
}

// create-cloudflare's own Worker templates turn Workers Logs on
// (workers-sdk packages/create-cloudflare/templates/hello-world/ts/wrangler.jsonc),
// and without the key a deploy to an existing Worker sends enabled: false
// (wrangler-dist/cli.js, `worker.observability ?? { enabled: false }`).
export const OBSERVABILITY = { on: "true", off: "false" } as const;

const DEFAULT_OBSERVABILITY = OBSERVABILITY.on;

const NO_SAMPLING = "";

const OBSERVABILITY_PATTERN = perEnvironmentPattern(
  `(?:${Object.values(OBSERVABILITY).join("|")})`,
);

const OBSERVABILITY_FORMAT = `a comma-separated list of <env>:<enabled>, plus at most one bare <enabled> for the top-level Worker, each true or false, or empty for the default (${DEFAULT_OBSERVABILITY})`;

// wrangler rejects a head_sampling_rate outside 0-1 (validateHeadSamplingRate).
const SAMPLING_RATE_SOURCE = "(?:0(?:\\.[0-9]+)?|1(?:\\.0+)?)";

const SAMPLING_PATTERN = perEnvironmentPattern(SAMPLING_RATE_SOURCE);

const SAMPLING_FORMAT = `${perEnvironmentFormat("rate")}, each rate from 0 to 1`;

function recordedBeforeNote(
  owner: string,
  before: RecordedBefore<string> | undefined,
): string {
  if (!before) return "";
  return `; ${before.value} for a project recorded before ${owner} ${before.version}, what its deploys already sent`;
}

/** `recordedBefore` is what a project recorded before the answer existed keeps. */
export function observabilityAnswerSpecs(
  owner: string,
  recordedBefore?: RecordedBefore<string>,
): AnswerSpecs {
  const note = recordedBeforeNote(owner, recordedBefore);
  return {
    [OBSERVABILITY_ANSWER.enabled]: {
      kind: "text",
      pattern: OBSERVABILITY_PATTERN,
      format: OBSERVABILITY_FORMAT,
      description: `Workers Logs (observability.enabled): a bare true or false for the Worker, which environments inherit, plus <env>:true|false to override one environment, e.g. true,dev:false; false writes enabled: false, so a deploy turns logs off (default: ${DEFAULT_OBSERVABILITY}${note}).`,
      default: DEFAULT_OBSERVABILITY,
      recordedBefore,
    },
    [OBSERVABILITY_ANSWER.sampling]: {
      kind: "text",
      pattern: SAMPLING_PATTERN,
      format: SAMPLING_FORMAT,
      description:
        "observability.head_sampling_rate, the share of requests logged: a bare <rate> for the Worker, which environments inherit, plus <env>:<rate> to override one environment, e.g. 1,prd:0.1 (default: none, so wrangler logs every request).",
      default: NO_SAMPLING,
    },
  };
}

// Projects recorded before the answer took environments hold a boolean.
function recordedEnabled(value: unknown): unknown {
  return typeof value === "boolean" ? String(value) : value;
}

function isEnabled(value: string): boolean {
  return value === OBSERVABILITY.on;
}

function block(
  enabled: boolean,
  rate: string | undefined,
): WranglerObservability {
  if (rate === undefined) return { enabled };
  return { enabled, head_sampling_rate: Number(rate) };
}

interface ParsedObservability {
  readonly enabled: PerEnvironment;
  readonly sampling: PerEnvironment;
}

function parseAnswers(
  label: (key: string) => string,
  answers: Readonly<Record<string, unknown>>,
): ParsedObservability {
  return {
    enabled: parsePerEnvironment(
      label(OBSERVABILITY_ANSWER.enabled),
      recordedEnabled(answers[OBSERVABILITY_ANSWER.enabled]),
      OBSERVABILITY_PATTERN,
      OBSERVABILITY_FORMAT,
    ),
    sampling: parsePerEnvironment(
      label(OBSERVABILITY_ANSWER.sampling),
      answers[OBSERVABILITY_ANSWER.sampling],
      SAMPLING_PATTERN,
      SAMPLING_FORMAT,
    ),
  };
}

function checkSampled(
  owner: string,
  target: string,
  enabled: boolean,
  rate: string | undefined,
): void {
  if (enabled || rate === undefined) return;
  throw new Error(
    `${owner}: ${OBSERVABILITY_ANSWER.sampling} sets a rate for ${target}, where ${OBSERVABILITY_ANSWER.enabled} is false; with Workers Logs off nothing is sampled. Turn them on with --answer ${owner}.${OBSERVABILITY_ANSWER.enabled}=${OBSERVABILITY.on}.`,
  );
}

/**
 * Answers come back untyped from the manifest, so each is checked here. An
 * environment's block is written whole, since wrangler takes an
 * environment's `observability` in place of the top-level one
 * (normalizeAndValidateEnvironment, `inheritable`).
 */
export function resolveObservability(
  owner: string,
  answers: Readonly<Record<string, unknown>>,
  environments: readonly string[],
): ObservabilitySettings {
  const label = (key: string) => `${owner}: ${key}`;
  const { enabled, sampling } = parseAnswers(label, answers);
  checkKnownEnvironments(
    label(OBSERVABILITY_ANSWER.enabled),
    enabled.environments.keys(),
    environments,
    owner,
  );
  checkKnownEnvironments(
    label(OBSERVABILITY_ANSWER.sampling),
    sampling.environments.keys(),
    environments,
    owner,
  );
  const topEnabled = isEnabled(enabled.topLevel ?? DEFAULT_OBSERVABILITY);
  checkSampled(owner, "the top-level Worker", topEnabled, sampling.topLevel);
  const overrides = new Map<string, WranglerObservability>();
  for (const environment of environments) {
    const ownEnabled = enabled.environments.get(environment);
    const ownRate = sampling.environments.get(environment);
    if (ownEnabled === undefined && ownRate === undefined) continue;
    const envEnabled =
      ownEnabled === undefined ? topEnabled : isEnabled(ownEnabled);
    checkSampled(owner, environment, envEnabled, ownRate);
    const inheritedRate = envEnabled ? sampling.topLevel : undefined;
    overrides.set(environment, block(envEnabled, ownRate ?? inheritedRate));
  }
  return {
    topLevel: block(topEnabled, sampling.topLevel),
    environments: overrides,
  };
}
