import type { AnswerSpecs } from "../../answers";
import { OPTIONAL_ENV_NAME } from "../db/app-role-answers";
import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import {
  RATE_LIMIT_SCALE_ENV_FORMAT,
  rateLimitScaleEnvCheck,
} from "./rate-limit-scale";
import {
  COOKIE_SAME_SITES,
  OTP_STORAGES,
  RATE_LIMIT_MODE,
  RATE_LIMIT_MODES,
  RATE_LIMIT_STORAGE,
  RATE_LIMIT_STORAGES,
  SECURE_COOKIE_MODE,
  SECURE_COOKIE_MODES,
  TOKEN_STORAGES,
} from "./sets";
import { trustedProxiesProblem } from "./trusted-proxies";

// The auth module version these answers arrived in; fixed, whatever the
// module's version is now.
const SECURITY_ANSWERS_SINCE = "0.11.0";

const HEADER = "[a-z0-9][a-z0-9-]{0,63}";
export const HEADER_LIST = new RegExp(`^${HEADER}(?:,${HEADER})*$`);
export const HEADER_LIST_FORMAT =
  "a comma-separated list of lowercase request header names, such as cf-connecting-ip";

// The list's shape only; trustedProxiesProblem checks each entry.
const PROXY = "[0-9a-fA-F.:]{1,45}(?:/[0-9]{1,3})?";
export const PROXY_LIST = new RegExp(`^(?:${PROXY}(?:,${PROXY})*)?$`);
export const PROXY_LIST_FORMAT =
  "empty or a comma-separated list of proxy IP addresses or CIDR ranges, such as 10.0.0.0/24";

const RULE_PATH = "/[a-z0-9_.*/-]{0,127}";
const RULE = `${RULE_PATH}=(?:\\d{1,7}:\\d{1,7}|off)`;
export const RULE_LIST = new RegExp(`^(?:${RULE}(?:,${RULE})*)?$`);
export const RULE_LIST_FORMAT =
  "empty or a comma-separated list of /path=<window seconds>:<max> or /path=off entries, a path lowercase and starting with /, * matching any segment text";

// What the template left to better-auth before these answers: its production-only
// memory limiter and its baseURL-scheme Secure flag. A project recorded earlier
// keeps them, since the database limiter needs a table it has not migrated.
const RECORDED_BEFORE = {
  rateLimit: {
    version: SECURITY_ANSWERS_SINCE,
    value: RATE_LIMIT_MODE.production,
  },
  rateLimitStorage: {
    version: SECURITY_ANSWERS_SINCE,
    value: RATE_LIMIT_STORAGE.memory,
  },
  secureCookies: {
    version: SECURITY_ANSWERS_SINCE,
    value: SECURE_COOKIE_MODE.auto,
  },
} as const;

export const SECURITY_ANSWER_SPECS: AnswerSpecs = {
  tokenStorage: {
    kind: "choice",
    values: TOKEN_STORAGES,
    description: `How email OTP codes and magic-link tokens are stored in the verification table: hashed (SHA-256) or plain (default: ${AUTH_DEFAULTS.tokenStorage}).`,
    default: AUTH_DEFAULTS.tokenStorage,
  },
  otpStorage: {
    kind: "choice",
    values: OTP_STORAGES,
    description:
      "How email OTP codes are stored, overriding tokenStorage for them: hashed, encrypted (with BETTER_AUTH_SECRET, so a database reader cannot try all codes against the hash) or plain (default: tokenStorage).",
  },
  rateLimit: {
    kind: "choice",
    values: RATE_LIMIT_MODES,
    description: `When better-auth's request rate limit runs: always (NODE_ENV=test included), production (NODE_ENV=production, better-auth's own default) or off (default: ${AUTH_DEFAULTS.rateLimit}).`,
    default: AUTH_DEFAULTS.rateLimit,
    recordedBefore: RECORDED_BEFORE.rateLimit,
  },
  rateLimitStorage: {
    kind: "choice",
    values: RATE_LIMIT_STORAGES,
    description: `Where rate limit counters live: database (a rateLimit table, shared by every instance and Worker) or memory (per process) (default: ${AUTH_DEFAULTS.rateLimitStorage}).`,
    default: AUTH_DEFAULTS.rateLimitStorage,
    recordedBefore: RECORDED_BEFORE.rateLimitStorage,
  },
  rateLimitWindowSeconds: {
    kind: "integer",
    ...AUTH_LIMITS.rateLimitWindowSeconds,
    description: `Rate limit window in seconds for paths without a rule of their own (default: ${AUTH_DEFAULTS.rateLimitWindowSeconds}).`,
    default: AUTH_DEFAULTS.rateLimitWindowSeconds,
  },
  rateLimitMax: {
    kind: "integer",
    ...AUTH_LIMITS.rateLimitMax,
    description: `Requests per window per client and path (default: ${AUTH_DEFAULTS.rateLimitMax}).`,
    default: AUTH_DEFAULTS.rateLimitMax,
  },
  rateLimitRules: {
    kind: "text",
    pattern: RULE_LIST,
    format: RULE_LIST_FORMAT,
    description:
      "Per-path limits over better-auth's own, as rateLimit.customRules: /path=<window seconds>:<max>, or /path=off to exempt a path (default: empty).",
    default: AUTH_DEFAULTS.rateLimitRules,
  },
  rateLimitScaleEnv: {
    kind: "text",
    pattern: OPTIONAL_ENV_NAME,
    format: RATE_LIMIT_SCALE_ENV_FORMAT,
    check: rateLimitScaleEnvCheck,
    description:
      "Env var auth-security.ts reads a whole number from at startup, multiplying rateLimitMax and every rateLimitRules max (never a window) in that environment, e.g. for a load test from a few addresses; unset or empty there, the limits apply as written. Empty answer: no variable is read (default: empty).",
    default: AUTH_DEFAULTS.rateLimitScaleEnv,
  },
  rateLimitScaleMax: {
    kind: "integer",
    ...AUTH_LIMITS.rateLimitScaleMax,
    description: `The largest value rateLimitScaleEnv's variable may hold; a larger one stops the backend at startup (default: ${AUTH_DEFAULTS.rateLimitScaleMax}).`,
    default: AUTH_DEFAULTS.rateLimitScaleMax,
  },
  ipAddressHeaders: {
    kind: "text",
    pattern: HEADER_LIST,
    format: HEADER_LIST_FORMAT,
    description: `Request headers better-auth reads the client IP from, in order, for rate limiting and sessions; only headers the backend's own proxy sets are trustworthy (default: ${AUTH_DEFAULTS.ipAddressHeaders}, better-auth's own).`,
    default: AUTH_DEFAULTS.ipAddressHeaders,
  },
  trustedProxies: {
    kind: "text",
    pattern: PROXY_LIST,
    format: PROXY_LIST_FORMAT,
    check: trustedProxiesProblem,
    description:
      "Your reverse proxies' addresses or CIDR ranges: a multi-hop x-forwarded-for is read right to left past them to the client. Empty, better-auth's own default, trusts only a single-value header (default: empty).",
    default: AUTH_DEFAULTS.trustedProxies,
  },
  secureCookies: {
    kind: "choice",
    values: SECURE_COOKIE_MODES,
    description: `When auth cookies carry Secure: always, production (NODE_ENV=production; elsewhere better-auth decides) or auto (better-auth decides from BETTER_AUTH_URL's scheme) (default: ${AUTH_DEFAULTS.secureCookies}).`,
    default: AUTH_DEFAULTS.secureCookies,
    recordedBefore: RECORDED_BEFORE.secureCookies,
  },
  backgroundTasks: {
    kind: "boolean",
    description: `Runs better-auth's deferred work (sending a verification or reset code, an invitation, cleanup) after the response instead of before it: on the backend Worker inside the request's ctx.waitUntil, so the Worker is not torn down mid-send, and on Bun in the running process. A send that fails then is logged, never answered, so the per-address limit's 429 is not seen for those emails (default: ${AUTH_DEFAULTS.backgroundTasks}).`,
    default: AUTH_DEFAULTS.backgroundTasks,
  },
  cookieSameSite: {
    kind: "choice",
    values: COOKIE_SAME_SITES,
    description: `SameSite of auth cookies: lax, strict (not with google sign-in), or none (needs secureCookies=always) (default: ${AUTH_DEFAULTS.cookieSameSite}).`,
    default: AUTH_DEFAULTS.cookieSameSite,
  },
};
