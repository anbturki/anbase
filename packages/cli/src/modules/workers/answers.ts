import type { AnswerSpecs } from "../../answers";
import {
  COMPATIBILITY_DATE_FORMAT,
  COMPATIBILITY_DATE_PATTERN,
} from "./compatibility";
import {
  checkWorkerName,
  defaultWorkerName,
  ENVIRONMENTS_FORMAT,
  ENVIRONMENTS_PATTERN,
  environmentWorkerName,
  WORKER_NAME_FORMAT,
  WORKER_NAME_PATTERN,
} from "./name";

/** The answers every Workers target takes. */
export interface WorkersAnswers extends Record<string, unknown> {
  workerName?: string;
  environments?: string;
  workersDev?: boolean;
  previewUrls?: boolean;
  compatibilityDate?: string;
  topLevelRelease?: boolean;
}

export const NO_ENVIRONMENTS = "";

// wrangler without --env deploys the top-level Worker, <name>
// (developers.cloudflare.com/workers/wrangler/environments/), which no
// environment's script targets; by default the bare script fails instead.
const DEFAULT_TOP_LEVEL_RELEASE = false;

/** A target's own defaults. An unset boolean leaves the field out of the config, so wrangler decides. */
export interface WorkersTarget {
  readonly moduleId: string;
  readonly nameSuffix: string;
  readonly workersDev?: boolean;
  readonly previewUrls?: boolean;
}

export interface WorkerSettings {
  readonly name: string;
  readonly environments: readonly string[];
  readonly workersDev: boolean | undefined;
  readonly previewUrls: boolean | undefined;
  readonly compatibilityDate: string | undefined;
  /** With environments, the bare release scripts deploy the top-level Worker instead of failing. */
  readonly topLevelRelease: boolean;
}

// wrangler: workers_dev defaults to true when the Worker has no routes, and
// an unset preview_urls keeps what is live (getSubdomainValues).
const WRANGLER_WORKERS_DEV =
  "wrangler's own: on while the Worker has no routes";
const WRANGLER_PREVIEW_URLS = "wrangler's own: whatever is live stays";

function booleanDefault(value: boolean | undefined, wrangler: string): string {
  return value === undefined ? `unset, ${wrangler}` : String(value);
}

export function workersAnswerSpecs(target: WorkersTarget): AnswerSpecs {
  return {
    workerName: {
      kind: "text",
      pattern: WORKER_NAME_PATTERN,
      format: WORKER_NAME_FORMAT,
      description: `The Worker's name; each environment deploys <name>-<env> (default: <app>-${target.nameSuffix}).`,
    },
    environments: {
      kind: "text",
      pattern: ENVIRONMENTS_PATTERN,
      format: ENVIRONMENTS_FORMAT,
      description:
        "Wrangler environments to generate, e.g. dev,prd: one env.<e> block each, repeating the bindings environments do not inherit (default: none).",
      default: NO_ENVIRONMENTS,
    },
    workersDev: {
      kind: "boolean",
      description: `Write workers_dev, serving the Worker on workers.dev (default: ${booleanDefault(target.workersDev, WRANGLER_WORKERS_DEV)}).`,
      default: target.workersDev,
    },
    previewUrls: {
      kind: "boolean",
      description: `Write preview_urls, serving each uploaded version on its own URL (default: ${booleanDefault(target.previewUrls, WRANGLER_PREVIEW_URLS)}).`,
      default: target.previewUrls,
    },
    compatibilityDate: {
      kind: "text",
      pattern: COMPATIBILITY_DATE_PATTERN,
      format: COMPATIBILITY_DATE_FORMAT,
      description:
        "The Worker's compatibility_date (default: the installed workerd's date).",
    },
    topLevelRelease: {
      kind: "boolean",
      description: `With environments, keep the bare release scripts (deploy/upload, or build:worker) releasing the top-level Worker, <name>, next to each <script>:<env>, for a layout that uses the top level as one of its Workers; false makes them fail naming the <script>:<env> ones (default: ${DEFAULT_TOP_LEVEL_RELEASE}).`,
      default: DEFAULT_TOP_LEVEL_RELEASE,
    },
  };
}

function optionalText(
  label: string,
  value: unknown,
  pattern: RegExp,
  format: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`${label} must be ${format}, not ${String(value)}.`);
  }
  return value;
}

/** An untyped manifest answer that must be a boolean when present. */
export function optionalBoolean(
  label: string,
  value: unknown,
): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new Error(`${label} must be true or false, not ${String(value)}.`);
  }
  return value;
}

export function splitEnvironments(
  label: string,
  raw: string,
): readonly string[] {
  const environments = raw === NO_ENVIRONMENTS ? [] : raw.split(",");
  const repeated = environments.find(
    (environment, index) => environments.indexOf(environment) !== index,
  );
  if (repeated !== undefined) {
    throw new Error(`${label} lists ${repeated} twice.`);
  }
  return environments;
}

/**
 * Answers come back untyped from the manifest, so each is checked here, and
 * every name wrangler would deploy (`<name>-<env>` included) must be valid.
 */
export function resolveWorkerSettings(
  target: WorkersTarget,
  appName: string,
  answers: Readonly<Record<string, unknown>>,
): WorkerSettings {
  const label = (key: string) => `${target.moduleId}: ${key}`;
  const name =
    optionalText(
      label("workerName"),
      answers.workerName,
      WORKER_NAME_PATTERN,
      WORKER_NAME_FORMAT,
    ) ?? defaultWorkerName(appName, target.nameSuffix);
  checkWorkerName(label("workerName"), name);
  const rawEnvironments =
    optionalText(
      label("environments"),
      answers.environments,
      ENVIRONMENTS_PATTERN,
      ENVIRONMENTS_FORMAT,
    ) ?? NO_ENVIRONMENTS;
  const environments = splitEnvironments(
    label("environments"),
    rawEnvironments,
  );
  for (const environment of environments) {
    checkWorkerName(
      label(`the ${environment} Worker name`),
      environmentWorkerName(name, environment),
    );
  }
  return {
    name,
    environments,
    workersDev:
      optionalBoolean(label("workersDev"), answers.workersDev) ??
      target.workersDev,
    previewUrls:
      optionalBoolean(label("previewUrls"), answers.previewUrls) ??
      target.previewUrls,
    compatibilityDate: optionalText(
      label("compatibilityDate"),
      answers.compatibilityDate,
      COMPATIBILITY_DATE_PATTERN,
      COMPATIBILITY_DATE_FORMAT,
    ),
    topLevelRelease:
      optionalBoolean(label("topLevelRelease"), answers.topLevelRelease) ??
      DEFAULT_TOP_LEVEL_RELEASE,
  };
}
