import { sharedConfigSpecifier } from "../paths";
import { AUTH_COOKIE_DOMAIN_ENV } from "./env";
import type { RateLimitRule } from "./rate-limit-rules";
import type { RateLimitScale } from "./rate-limit-scale";
import { AUTH_MODEL } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { modelOptionEntries, renderEntries } from "./schema-names-source";
import type { SecurityPlan } from "./security";
import {
  RATE_LIMIT_MODE,
  type RateLimitMode,
  SECURE_COOKIE_MODE,
  type SecureCookieMode,
} from "./sets";
import { includeIf } from "./source";

export const AUTH_SECURITY_FILE = {
  file: "auth-security",
  exported: "authSecurity",
  otpStorage: "OTP_STORAGE",
  magicLinkStorage: "MAGIC_LINK_STORAGE",
} as const;

const RATE_LIMIT_ENABLED = {
  [RATE_LIMIT_MODE.always]: "true",
  [RATE_LIMIT_MODE.production]: "config.env.isProduction",
  [RATE_LIMIT_MODE.off]: "false",
} as const satisfies Record<RateLimitMode, string>;

// undefined leaves the Secure flag to better-auth: https BETTER_AUTH_URL, or
// NODE_ENV=production when the URL is unknown (cookies/index.mjs).
const SECURE_COOKIES = {
  [SECURE_COOKIE_MODE.always]: "true",
  [SECURE_COOKIE_MODE.production]: "config.env.isProduction ? true : undefined",
  [SECURE_COOKIE_MODE.auto]: "undefined",
} as const satisfies Record<SecureCookieMode, string>;

function quoted(values: readonly string[]): string {
  return values.map((value) => `"${value}"`).join(", ");
}

const RULE_COMMENT = `// Per path: { window, max } in seconds, or false to exempt it; "*" matches
// any text in a segment.`;

function customRule(rule: RateLimitRule, indent: string): string {
  const limit =
    "off" in rule ? "false" : `{ window: ${rule.window}, max: ${rule.max} }`;
  return `${indent}"${rule.path}": ${limit},\n`;
}

function customRules(rules: readonly RateLimitRule[], indent: string): string {
  if (!rules.length) return "{}";
  const entries = rules.map((rule) => customRule(rule, `${indent}  `));
  return `{\n${entries.join("")}${indent}}`;
}

function indented(text: string, indent: string): string {
  return text
    .split("\n")
    .map((line) => `${indent}${line}`)
    .join("\n");
}

// The answers' limits as data, and the function an environment's scale runs
// through: windows stay, every max is multiplied, so nothing is ever lowered.
function scaleDeclarations(plan: SecurityPlan, scale: RateLimitScale): string {
  return `type RateLimitWindow = { readonly window: number; readonly max: number };
type RateLimitRules = Readonly<Record<string, RateLimitWindow | false>>;

// The limits the answers set. The scale read below multiplies every max by a
// whole number from 1 to RATE_LIMIT_SCALE_MAX, never a window, so an
// environment can raise them and never lower them; unset, they apply as written.
export const RATE_LIMIT: RateLimitWindow = {
  window: ${plan.rateLimitWindowSeconds},
  max: ${plan.rateLimitMax},
};
${RULE_COMMENT}
export const RATE_LIMIT_RULES: RateLimitRules = ${customRules(plan.rateLimitRules, "")};
export const RATE_LIMIT_SCALE_MAX = ${scale.max};

function scaled(limit: RateLimitWindow, scale: number): RateLimitWindow {
  return { window: limit.window, max: limit.max * scale };
}

/** RATE_LIMIT and RATE_LIMIT_RULES with every max multiplied by scale. */
export function scaledRateLimit(scale: number) {
  const valid =
    Number.isInteger(scale) && scale >= 1 && scale <= RATE_LIMIT_SCALE_MAX;
  if (!valid) {
    throw new RangeError(
      \`Rate limit scale must be a whole number from 1 to \${RATE_LIMIT_SCALE_MAX}, not \${scale}.\`,
    );
  }
  const customRules: Record<string, RateLimitWindow | false> = {};
  for (const [path, rule] of Object.entries(RATE_LIMIT_RULES)) {
    customRules[path] = rule === false ? false : scaled(rule, scale);
  }
  return { ...scaled(RATE_LIMIT, scale), customRules };
}

`;
}

function scaleEnvField(scale: RateLimitScale | undefined): string {
  if (scale === undefined) return "";
  return `    ${scale.env}: blankAsUnset(
      z.coerce.number().int().min(1).max(RATE_LIMIT_SCALE_MAX),
    ),
`;
}

function rateLimitValues(plan: SecurityPlan): string {
  const scale = plan.rateLimitScale;
  if (scale !== undefined) {
    return `    ...scaledRateLimit(env.${scale.env} ?? 1),\n`;
  }
  return `    window: ${plan.rateLimitWindowSeconds},
    max: ${plan.rateLimitMax},
${indented(RULE_COMMENT, "    ")}
    customRules: ${customRules(plan.rateLimitRules, "    ")},
`;
}

export const BACKGROUND_PACKAGE = "@anbase/elysia";
const BACKGROUND_IMPORT = `import { currentWorkerContext } from "${BACKGROUND_PACKAGE}";\n`;

// One handler serves both deploy targets: inside a backend Worker request
// currentWorkerContext() is set, on Bun it is not and the process keeps the
// task running.
const BACKGROUND_HANDLER = `// better-auth's deferred work (emails, cleanup) runs after the response. On a
// backend Worker the request's waitUntil keeps it alive until the task
// settles; on Bun the running process does.
function runInBackground(task: Promise<unknown>): void {
  currentWorkerContext()?.waitUntil(task);
}

`;

const BACKGROUND_FIELD = "    backgroundTasks: { handler: runInBackground },\n";

/** Token storage, rate limiting and cookie attributes, spread into betterAuth() by auth.ts. */
export function authSecuritySource(
  plan: SecurityPlan,
  scope: string,
  names: SchemaNames,
): string {
  const scale = plan.rateLimitScale;
  const scaleBlock = scale === undefined ? "" : scaleDeclarations(plan, scale);
  return `${includeIf(plan.backgroundTasks, BACKGROUND_IMPORT)}import { blankAsUnset, loadEnv } from "@anbase/env";
import { config } from "${sharedConfigSpecifier(scope)}";
import type { BetterAuthOptions } from "better-auth";
import { z } from "zod";

// How emailed codes and sign-in links are kept in the verification table.
export const ${AUTH_SECURITY_FILE.otpStorage} = "${plan.otpStorage}";
export const ${AUTH_SECURITY_FILE.magicLinkStorage} = "${plan.tokenStorage}";

// A bare host name such as example.com; anything else fails at startup.
const COOKIE_DOMAIN = /^\\.?[a-z0-9-]+(\\.[a-z0-9-]+)+$/i;

${scaleBlock}const env = loadEnv(
  z.object({
    ${AUTH_COOKIE_DOMAIN_ENV}: blankAsUnset(z.string().regex(COOKIE_DOMAIN)),
${scaleEnvField(plan.rateLimitScale)}  }),
);

${includeIf(plan.backgroundTasks, BACKGROUND_HANDLER)}// Set, the auth cookies carry Domain=<value>, so every subdomain receives them.
function crossSubDomainCookies() {
  const domain = env.${AUTH_COOKIE_DOMAIN_ENV};
  if (domain === undefined) return undefined;
  return { enabled: true, domain };
}

// better-auth's own rules stay on top: sign-in and sign-up 3 per 10 seconds,
// reset and verification emails 3 per minute (api/rate-limiter).
export const ${AUTH_SECURITY_FILE.exported} = {
  rateLimit: {
    enabled: ${RATE_LIMIT_ENABLED[plan.rateLimit]},
    storage: "${plan.rateLimitStorage}",
${rateLimitValues(plan)}${renderEntries(modelOptionEntries(names, AUTH_MODEL.rateLimit), 2)}  },
  advanced: {
    // Only a header the backend's own proxy sets is trustworthy: a client can
    // send any x-forwarded-for when it reaches the backend directly. With no
    // trusted proxies a multi-hop x-forwarded-for resolves to no client, and
    // every such request shares one bucket (@better-auth/core utils/ip.mjs).
    ipAddress: {
      ipAddressHeaders: [${quoted(plan.ipAddressHeaders)}],
      trustedProxies: [${quoted(plan.trustedProxies)}],
    },
    useSecureCookies: ${SECURE_COOKIES[plan.secureCookies]},
    defaultCookieAttributes: { sameSite: "${plan.cookieSameSite}" },
    crossSubDomainCookies: crossSubDomainCookies(),
${includeIf(plan.backgroundTasks, BACKGROUND_FIELD)}  },
} satisfies Pick<BetterAuthOptions, "rateLimit" | "advanced">;
`;
}
