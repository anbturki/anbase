import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import {
  AUTH_METHODS,
  type EnabledMethods,
  SOCIAL_AUTH_METHODS,
} from "./methods";
import { parseRateLimitRules, type RateLimitRule } from "./rate-limit-rules";
import {
  type RateLimitScale,
  type RateLimitScaleAnswers,
  rateLimitScaleEnv,
} from "./rate-limit-scale";
import {
  HEADER_LIST,
  HEADER_LIST_FORMAT,
  PROXY_LIST,
  PROXY_LIST_FORMAT,
} from "./security-answers";
import {
  COOKIE_SAME_SITE,
  COOKIE_SAME_SITES,
  type CookieSameSite,
  OTP_STORAGES,
  type OtpStorage,
  RATE_LIMIT_MODES,
  RATE_LIMIT_STORAGES,
  type RateLimitMode,
  type RateLimitStorage,
  SECURE_COOKIE_MODE,
  SECURE_COOKIE_MODES,
  type SecureCookieMode,
  TOKEN_STORAGES,
  type TokenStorage,
} from "./sets";
import { trustedProxiesProblem } from "./trusted-proxies";

export interface SecurityAnswers extends RateLimitScaleAnswers {
  tokenStorage?: string;
  otpStorage?: string;
  rateLimit?: string;
  rateLimitStorage?: string;
  rateLimitWindowSeconds?: number;
  rateLimitMax?: number;
  rateLimitRules?: string;
  ipAddressHeaders?: string;
  trustedProxies?: string;
  secureCookies?: string;
  cookieSameSite?: string;
  backgroundTasks?: boolean;
}

export interface SecurityPlan {
  readonly tokenStorage: TokenStorage;
  readonly otpStorage: OtpStorage;
  readonly rateLimit: RateLimitMode;
  readonly rateLimitStorage: RateLimitStorage;
  readonly rateLimitWindowSeconds: number;
  readonly rateLimitMax: number;
  readonly rateLimitRules: readonly RateLimitRule[];
  readonly rateLimitScale: RateLimitScale | undefined;
  readonly ipAddressHeaders: readonly string[];
  readonly trustedProxies: readonly string[];
  readonly secureCookies: SecureCookieMode;
  readonly cookieSameSite: CookieSameSite;
  readonly backgroundTasks: boolean;
}

type Limit = { readonly min: number; readonly max: number };

export function choice<T extends string>(
  key: string,
  values: readonly T[],
  value: unknown,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  const found = values.find((known) => known === value);
  if (found === undefined) {
    throw new Error(
      `auth: ${key} must be one of ${values.join(", ")}, not ${String(value)}.`,
    );
  }
  return found;
}

export function flag(key: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    throw new Error(
      `auth: ${key} must be true or false, not ${String(value)}.`,
    );
  }
  return value;
}

export function integer(
  key: string,
  value: unknown,
  fallback: number,
  limit: Limit,
): number {
  if (value === undefined) return fallback;
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= limit.min &&
    value <= limit.max;
  if (!valid) {
    throw new Error(
      `auth: ${key} must be an integer from ${limit.min} to ${limit.max}, not ${String(value)}.`,
    );
  }
  return value;
}

function headers(value: unknown): string[] {
  const text = value ?? AUTH_DEFAULTS.ipAddressHeaders;
  if (typeof text !== "string" || !HEADER_LIST.test(text)) {
    throw new Error(
      `auth: ipAddressHeaders must be ${HEADER_LIST_FORMAT}, not ${String(value)}.`,
    );
  }
  return [...new Set(text.split(","))];
}

function proxies(value: unknown): string[] {
  const text = value ?? AUTH_DEFAULTS.trustedProxies;
  if (typeof text !== "string" || !PROXY_LIST.test(text)) {
    throw new Error(
      `auth: trustedProxies must be ${PROXY_LIST_FORMAT}, not ${String(value)}.`,
    );
  }
  const problem = trustedProxiesProblem(text);
  if (problem !== undefined) {
    throw new Error(`auth: trustedProxies: ${problem}.`);
  }
  if (text === "") return [];
  return [...new Set(text.split(","))];
}

function rateLimitScale(answers: SecurityAnswers): RateLimitScale | undefined {
  const env = rateLimitScaleEnv(answers.rateLimitScaleEnv);
  const max = integer(
    "rateLimitScaleMax",
    answers.rateLimitScaleMax,
    AUTH_DEFAULTS.rateLimitScaleMax,
    AUTH_LIMITS.rateLimitScaleMax,
  );
  if (env === "") return undefined;
  return { env, max };
}

function cookieAttributes(answers: SecurityAnswers, methods: EnabledMethods) {
  const secureCookies = choice(
    "secureCookies",
    SECURE_COOKIE_MODES,
    answers.secureCookies,
    AUTH_DEFAULTS.secureCookies,
  );
  const cookieSameSite = choice(
    "cookieSameSite",
    COOKIE_SAME_SITES,
    answers.cookieSameSite,
    AUTH_DEFAULTS.cookieSameSite,
  );
  // Browsers drop a SameSite=None cookie that is not also Secure.
  if (
    cookieSameSite === COOKIE_SAME_SITE.none &&
    secureCookies !== SECURE_COOKIE_MODE.always
  ) {
    throw new Error(
      "auth: cookieSameSite=none needs secureCookies=always: browsers refuse a SameSite=None cookie without Secure.",
    );
  }
  // The provider redirects back cross-site, so a Strict state cookie is not
  // sent and the callback fails (better-auth state.mjs parseGenericState).
  const social = SOCIAL_AUTH_METHODS.filter((method) => methods.has(method));
  if (cookieSameSite === COOKIE_SAME_SITE.strict && social.length) {
    throw new Error(
      `auth: cookieSameSite=strict cannot be used with ${social.join(", ")} sign-in: the provider's callback is a cross-site request, the browser withholds a Strict state cookie from it, and every sign-in fails with state_mismatch. Use lax.`,
    );
  }
  return { secureCookies, cookieSameSite };
}

/** The token, rate limit and cookie settings, checked as every other answer is. */
export function resolveSecurity(
  answers: SecurityAnswers,
  methods: EnabledMethods = new Set(AUTH_METHODS),
): SecurityPlan {
  const tokenStorage = choice(
    "tokenStorage",
    TOKEN_STORAGES,
    answers.tokenStorage,
    AUTH_DEFAULTS.tokenStorage,
  );
  return {
    tokenStorage,
    otpStorage: choice(
      "otpStorage",
      OTP_STORAGES,
      answers.otpStorage,
      tokenStorage,
    ),
    rateLimit: choice(
      "rateLimit",
      RATE_LIMIT_MODES,
      answers.rateLimit,
      AUTH_DEFAULTS.rateLimit,
    ),
    rateLimitStorage: choice(
      "rateLimitStorage",
      RATE_LIMIT_STORAGES,
      answers.rateLimitStorage,
      AUTH_DEFAULTS.rateLimitStorage,
    ),
    rateLimitWindowSeconds: integer(
      "rateLimitWindowSeconds",
      answers.rateLimitWindowSeconds,
      AUTH_DEFAULTS.rateLimitWindowSeconds,
      AUTH_LIMITS.rateLimitWindowSeconds,
    ),
    rateLimitMax: integer(
      "rateLimitMax",
      answers.rateLimitMax,
      AUTH_DEFAULTS.rateLimitMax,
      AUTH_LIMITS.rateLimitMax,
    ),
    rateLimitRules: parseRateLimitRules(answers.rateLimitRules),
    rateLimitScale: rateLimitScale(answers),
    ipAddressHeaders: headers(answers.ipAddressHeaders),
    trustedProxies: proxies(answers.trustedProxies),
    ...cookieAttributes(answers, methods),
    backgroundTasks: flag(
      "backgroundTasks",
      answers.backgroundTasks,
      AUTH_DEFAULTS.backgroundTasks,
    ),
  };
}
