import type { Ctx, DeepReadonly, Manifest } from "@anbase/scaffold";
import { type AnswerSpec, isUnset, parseRecordedAnswer } from "../../answers";
import { AUTH_MODULE_ID } from "../auth/files";
import { AUTH_MOUNT, DEFAULT_PUBLISHED_PREFIX } from "../auth/sent-links";
import { API_MOUNT, WEBHOOKS_MOUNT } from "../paths";
import { DEFAULT_HEALTH_PATH } from "./health-path";
import { BACKEND_MODULE_ID } from "./module-id";

export const HEALTH_ANSWER_KEYS = {
  path: "healthPath",
  logSkipPaths: "logSkipPaths",
} as const;

type HealthAnswerKey =
  (typeof HEALTH_ANSWER_KEYS)[keyof typeof HEALTH_ANSWER_KEYS];

export type HealthAnswers = { [K in HealthAnswerKey]?: string };

const NO_LOG_SKIP_PATHS = "";

const PATH_LIST_SEPARATOR = ",";

// Lowercase segments of letters, digits, `.`, `_` and `-`, never `.` or `..`:
// safe inside a generated string literal, and never an Elysia `:param` or `*`.
const PATH_SOURCE = String.raw`(?:\/(?!\.{1,2}(?:\/|${PATH_LIST_SEPARATOR}|$))[a-z0-9._-]+)+`;

export const ROUTE_PATH_PATTERN = new RegExp(`^${PATH_SOURCE}$`);

export function isRoutePath(value: string): boolean {
  return ROUTE_PATH_PATTERN.test(value);
}

const LOG_SKIP_PATHS_PATTERN = new RegExp(
  `^(?:${PATH_SOURCE}(?:${PATH_LIST_SEPARATOR}${PATH_SOURCE})*)?$`,
);

const HEALTH_PATH_FORMAT = `a lowercase path such as ${DEFAULT_HEALTH_PATH} or ${API_MOUNT}${DEFAULT_HEALTH_PATH}`;

const LOG_SKIP_PATHS_FORMAT = `comma-separated lowercase paths such as ${API_MOUNT}/metrics, or empty`;

/** Paths generated modules mount routes under, so a health route there is shadowed or shadows them. */
const GENERATED_MOUNTS = [
  AUTH_MOUNT,
  WEBHOOKS_MOUNT,
  DEFAULT_PUBLISHED_PREFIX,
] as const;

function isUnder(path: string, mount: string): boolean {
  return path === mount || path.startsWith(`${mount}/`);
}

function mountCollision(
  path: string,
  mounts: readonly string[],
): string | undefined {
  const mount = mounts.find((candidate) => isUnder(path, candidate));
  if (mount === undefined) return undefined;
  return `it is under ${mount}, which generated routes use; pick a path outside ${mounts.join(", ")}`;
}

export const HEALTH_ANSWER_SPECS = {
  [HEALTH_ANSWER_KEYS.path]: {
    kind: "text",
    pattern: ROUTE_PATH_PATTERN,
    format: HEALTH_PATH_FORMAT,
    check: (path: string, manifest?: Manifest) =>
      generatedMountCollision(path, manifest),
    description: `Path the health route answers on, also left out of the access log; ${API_MOUNT}${DEFAULT_HEALTH_PATH} reaches it on a deploy that routes only ${API_MOUNT}/* to the backend (default: ${DEFAULT_HEALTH_PATH}).`,
    default: DEFAULT_HEALTH_PATH,
  },
  [HEALTH_ANSWER_KEYS.logSkipPaths]: {
    kind: "text",
    pattern: LOG_SKIP_PATHS_PATTERN,
    format: LOG_SKIP_PATHS_FORMAT,
    description:
      "More paths the access log leaves out, after the health path (default: none).",
    default: NO_LOG_SKIP_PATHS,
  },
} as const satisfies Record<HealthAnswerKey, AnswerSpec>;

// Answers come back untyped from the manifest, so each is checked here too.
function answerOf(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
  key: HealthAnswerKey,
): string {
  const spec = HEALTH_ANSWER_SPECS[key];
  const recorded = answers[key];
  const value = isUnset(recorded) ? spec.default : recorded;
  const name = `${BACKEND_MODULE_ID}.${key}`;
  return String(parseRecordedAnswer(spec, value, name, ctx.manifest));
}

function publishedPrefixOf(
  manifest: DeepReadonly<Manifest> | undefined,
): string | undefined {
  const prefix = manifest?.modules[AUTH_MODULE_ID]?.answers?.publishedPrefix;
  return typeof prefix === "string" ? prefix : undefined;
}

// A project may publish auth links under its own prefix, recorded by auth.
function mountsOf(manifest: DeepReadonly<Manifest> | undefined): string[] {
  const prefix = publishedPrefixOf(manifest);
  if (prefix === undefined) return [...GENERATED_MOUNTS];
  return [...GENERATED_MOUNTS, prefix];
}

/** Why `path` would collide with a generated mount, or undefined when it does not. */
export function generatedMountCollision(
  path: string,
  manifest: DeepReadonly<Manifest> | undefined,
): string | undefined {
  return mountCollision(path, mountsOf(manifest));
}

export function healthPath(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
): string {
  return answerOf(ctx, answers, HEALTH_ANSWER_KEYS.path);
}

/** The access log's skipPaths: the health path first, then `logSkipPaths` in order. */
export function logSkipPaths(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
): string[] {
  const extra = answerOf(ctx, answers, HEALTH_ANSWER_KEYS.logSkipPaths);
  const paths = [healthPath(ctx, answers)];
  if (extra === NO_LOG_SKIP_PATHS) return paths;
  return [...new Set([...paths, ...extra.split(PATH_LIST_SEPARATOR)])];
}

/** The recorded health path when `prefix` covers it, so auth can refuse that prefix. */
export function recordedHealthPathUnder(
  ctx: Ctx,
  prefix: string,
): string | undefined {
  const recorded = ctx.manifest.modules[BACKEND_MODULE_ID]?.answers ?? {};
  const value = recorded[HEALTH_ANSWER_KEYS.path];
  const path = isUnset(value) ? DEFAULT_HEALTH_PATH : value;
  if (typeof path !== "string" || !isUnder(path, prefix)) return undefined;
  return path;
}
