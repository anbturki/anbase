import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import { RULE_LIST, RULE_LIST_FORMAT } from "./security-answers";
import { AUTH_MOUNT } from "./sent-links";

const OFF = "off";
const ROOT = "/";
const DOT_SEGMENTS = [".", ".."];

/** One better-auth rateLimit.customRules entry: a limit, or the path exempt. */
export type RateLimitRule =
  | { readonly path: string; readonly window: number; readonly max: number }
  | { readonly path: string; readonly off: true };

function fail(message: string): never {
  throw new Error(`auth: rateLimitRules ${message}`);
}

function inRange(value: number, limit: { min: number; max: number }): boolean {
  return value >= limit.min && value <= limit.max;
}

// better-auth matches customRules against the path under its own basePath,
// trailing slashes removed (@better-auth/core utils/url.mjs normalizePathname),
// so a rule naming the mount itself, or a path it could never produce, would
// silently never apply.
function checkPath(path: string): void {
  if (path === ROOT) return;
  if (path === AUTH_MOUNT || path.startsWith(`${AUTH_MOUNT}/`)) {
    fail(
      `names ${path}; paths are relative to the auth mount, so write it without ${AUTH_MOUNT}.`,
    );
  }
  const segments = path.slice(1).split("/");
  const invalid = segments.some(
    (segment) => segment === "" || DOT_SEGMENTS.includes(segment),
  );
  if (invalid) {
    fail(
      `names ${path}, which has an empty, "." or ".." segment or a trailing /.`,
    );
  }
}

function ruleOf(entry: string): RateLimitRule {
  const [path = "", spec = ""] = entry.split("=");
  checkPath(path);
  if (spec === OFF) return { path, off: true };
  const [window = 0, max = 0] = spec.split(":").map(Number);
  if (!inRange(window, AUTH_LIMITS.rateLimitWindowSeconds)) {
    fail(
      `gives ${path} a window of ${window} seconds; use ${AUTH_LIMITS.rateLimitWindowSeconds.min} to ${AUTH_LIMITS.rateLimitWindowSeconds.max}.`,
    );
  }
  if (!inRange(max, AUTH_LIMITS.rateLimitMax)) {
    fail(
      `gives ${path} a max of ${max}; use ${AUTH_LIMITS.rateLimitMax.min} to ${AUTH_LIMITS.rateLimitMax.max}.`,
    );
  }
  return { path, window, max };
}

export function parseRateLimitRules(value: unknown): RateLimitRule[] {
  const text = value ?? AUTH_DEFAULTS.rateLimitRules;
  if (typeof text !== "string" || !RULE_LIST.test(text)) {
    fail(`must be ${RULE_LIST_FORMAT}, not ${String(value)}.`);
  }
  if (text === "") return [];
  const rules = text.split(",").map(ruleOf);
  const paths = rules.map((rule) => rule.path);
  const repeated = paths.filter((path, index) => paths.indexOf(path) !== index);
  if (repeated.length) fail(`names ${repeated.join(", ")} more than once.`);
  return rules;
}
