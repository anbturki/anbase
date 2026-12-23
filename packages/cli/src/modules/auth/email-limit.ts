import type { Ctx } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import { anbaseSpec } from "../../versions";
import { upgradeApplyLine } from "../answer-flag";
import { BACKEND_DIR } from "../paths";
import { RATE_LIMIT_STORAGE, resolveRateLimit } from "../rate-limit/answers";
import { RATE_LIMIT_MODULE_ID } from "../rate-limit/module-id";
import { removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { BACKEND_WORKERS_MODULE_ID } from "../workers/module-id";
import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import { enabledEmailPlugins } from "./email-plugins";
import { AUTH_CONFIG_PATH, AUTH_MODULE_ID } from "./files";
import { enabledMethods } from "./methods";
import type { AuthAnswers } from "./module-answers";
import { integer } from "./security";
import { includeIf } from "./source";

// The auth module version these answers arrived in; fixed, whatever the
// module's version is now.
export const EMAIL_SAFETY_ANSWERS_SINCE = "0.26.0";

const MS_PER_SECOND = 1000;

export interface EmailLimitAnswers {
  signInEmailLimit?: number;
  signInEmailWindowSeconds?: number;
}

export interface EmailLimitPlan {
  readonly limit: number;
  readonly windowSeconds: number;
}

/** The plugin auth writes when the per-address limit is on, and the list auth.ts spreads. */
export const AUTH_EMAIL_LIMIT_FILE = {
  file: "auth-email-limit",
  exported: "authEmailLimitPlugins",
} as const;

export const AUTH_EMAIL_LIMIT_PATH = `${BACKEND_DIR}/src/lib/${AUTH_EMAIL_LIMIT_FILE.file}.ts`;

/** The code a refused request answers with, so a client can show its own copy. */
export const EMAIL_SEND_LIMIT_CODE = "EMAIL_SEND_LIMIT";

// Keeps these counts apart from every other limiter on the shared store.
export const EMAIL_LIMIT_KEY_PREFIX = "auth-email:";

const RATE_LIMIT_PACKAGE = "@anbase/rate-limit";
const RATE_LIMIT_LIB = "./rate-limit";

/**
 * better-auth's routes that create and send a sign-in, verification, reset or
 * email-change secret for an address, and the body field naming it
 * (plugins/magic-link/index.mjs, plugins/email-otp/routes.mjs, 1.7.6). Each
 * stores the new secret before its send callback runs, and the email-otp ones
 * replace the address's earlier code, so the limit runs before the handler.
 */
export const EMAIL_SECRET_ROUTES = [
  { path: "/sign-in/magic-link", field: "email" },
  { path: "/email-otp/send-verification-otp", field: "email" },
  { path: "/email-otp/request-password-reset", field: "email" },
  { path: "/forget-password/email-otp", field: "email" },
  { path: "/email-otp/request-email-change", field: "newEmail" },
] as const;

export const EMAIL_LIMIT_ANSWER_SPECS: AnswerSpecs = {
  signInEmailLimit: {
    kind: "integer",
    ...AUTH_LIMITS.signInEmailLimit,
    description: `How many requests for a sign-in, verification, password-reset or email-change code or link one address may make per signInEmailWindowSeconds, whoever asks: better-auth's own limit counts per IP and path, so without this anyone can fill an inbox from many IPs. Checked before better-auth creates the code or link, so a refused request leaves the address's earlier one valid; it answers 429 with code ${EMAIL_SEND_LIMIT_CODE} and Retry-After. 0 turns it off (default: ${AUTH_DEFAULTS.signInEmailLimit}).`,
    default: AUTH_DEFAULTS.signInEmailLimit,
    // Earlier projects sent without a per-address limit; they keep that
    // until they set one.
    recordedBefore: { version: EMAIL_SAFETY_ANSWERS_SINCE, value: 0 },
  },
  signInEmailWindowSeconds: {
    kind: "integer",
    ...AUTH_LIMITS.signInEmailWindowSeconds,
    description: `The window signInEmailLimit counts in, in seconds (default: ${AUTH_DEFAULTS.signInEmailWindowSeconds}).`,
    default: AUTH_DEFAULTS.signInEmailWindowSeconds,
  },
};

/** The per-address limit, or null when signInEmailLimit is 0. */
export function resolveEmailLimit(
  answers: EmailLimitAnswers,
): EmailLimitPlan | null {
  const limit = integer(
    "signInEmailLimit",
    answers.signInEmailLimit,
    AUTH_DEFAULTS.signInEmailLimit,
    AUTH_LIMITS.signInEmailLimit,
  );
  const windowSeconds = integer(
    "signInEmailWindowSeconds",
    answers.signInEmailWindowSeconds,
    AUTH_DEFAULTS.signInEmailWindowSeconds,
    AUTH_LIMITS.signInEmailWindowSeconds,
  );
  if (limit === 0) return null;
  return { limit, windowSeconds };
}

/** Whether auth.ts spreads the limit plugin: it is on, and a code or link is emailed. */
export function limitsEmailSecrets(answers: AuthAnswers): boolean {
  if (resolveEmailLimit(answers) === null) return false;
  return enabledEmailPlugins(enabledMethods(answers)).length > 0;
}

export function emailLimitImport(enabled: boolean): string {
  return includeIf(
    enabled,
    `import { ${AUTH_EMAIL_LIMIT_FILE.exported} } from "./${AUTH_EMAIL_LIMIT_FILE.file}";\n`,
  );
}

export function emailLimitSpread(enabled: boolean): string {
  return includeIf(enabled, `    ...${AUTH_EMAIL_LIMIT_FILE.exported},\n`);
}

// Biome sorts a package import before better-auth and a relative one after it.
function limiterImports(shared: boolean): { before: string; after: string } {
  if (shared) {
    return {
      before: "",
      after: `import { rateLimiter } from "${RATE_LIMIT_LIB}";\n`,
    };
  }
  return {
    before: `import { memoryRateLimiter } from "${RATE_LIMIT_PACKAGE}";\n`,
    after: "",
  };
}

function limiterLines(shared: boolean): string {
  if (shared) {
    return `// Counts wherever ${RATE_LIMIT_LIB}.ts keeps its counts.
const limiter = rateLimiter({
  ...AUTH_EMAIL_LIMIT,
  keyPrefix: "${EMAIL_LIMIT_KEY_PREFIX}",
});`;
  }
  return `// Counts in this process: a backend Worker counts per isolate. The
// rate-limit module with storage=database shares the counts.
const limiter = memoryRateLimiter(AUTH_EMAIL_LIMIT);`;
}

function routeLines(): string {
  return EMAIL_SECRET_ROUTES.map(
    (route) => `  ["${route.path}", "${route.field}"],\n`,
  ).join("");
}

/**
 * apps/backend/src/lib/auth-email-limit.ts. `shared` builds the limiter
 * through the rate-limit module's rateLimiter instead of one in memory.
 */
export function emailLimitSource(
  plan: EmailLimitPlan,
  shared: boolean,
): string {
  const imports = limiterImports(shared);
  return `${imports.before}import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
${imports.after}
// How many requests for an emailed code or link one address may make per
// window, whoever asks: better-auth's own limit counts per IP and path.
export const AUTH_EMAIL_LIMIT = {
  limit: ${plan.limit},
  windowMs: ${plan.windowSeconds} * ${MS_PER_SECOND},
} as const;

${limiterLines(shared)}

// The routes that create a code or link for an address, and the body field
// naming it. Checked before the handler: each route stores the new secret
// before it sends, and an email-otp route replaces the address's earlier code,
// so a refused request must never reach it.
const ADDRESS_FIELDS: ReadonlyMap<string, string> = new Map([
${routeLines()}]);

const HMAC = { name: "HMAC", hash: "SHA-256" } as const;

// Counted by an HMAC keyed with the auth secret: the counter store holds no
// address, and a key cannot be matched to one without that secret.
async function addressKey(secret: string, address: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), HMAC, false, ["sign"]);
  const signed = await crypto.subtle.sign(HMAC, key, encoder.encode(address.trim().toLowerCase()));
  return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function addressIn(body: unknown, field: string): string | null {
  if (typeof body !== "object" || body === null) return null;
  const value: unknown = Reflect.get(body, field);
  return typeof value === "string" ? value : null;
}

const authEmailLimit = {
  id: "auth-email-limit",
  hooks: {
    before: [
      {
        matcher: (context) => ADDRESS_FIELDS.has(context.path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const field = ADDRESS_FIELDS.get(ctx.path ?? "");
          if (field === undefined) return;
          // Anything else is the route's own 400 to give.
          const address = addressIn(ctx.body, field);
          if (address === null) return;
          const result = await limiter.admit(await addressKey(ctx.context.secret, address));
          if (result.allowed) return;
          const retryAfterSeconds = Math.ceil(result.retryAfterMs / ${MS_PER_SECOND});
          throw new APIError(
            "TOO_MANY_REQUESTS",
            {
              code: "${EMAIL_SEND_LIMIT_CODE}",
              message: "Too many emails were sent to this address. Try again later.",
            },
            { "Retry-After": String(retryAfterSeconds) },
          );
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

/** Refuses with 429 ${EMAIL_SEND_LIMIT_CODE} once an address has had this window's requests. */
export const ${AUTH_EMAIL_LIMIT_FILE.exported} = [authEmailLimit] as const;
`;
}

function sharesCounts(ctx: Ctx, rateLimitApplied: boolean): boolean {
  if (!rateLimitApplied) return false;
  const answers = ctx.manifest.modules[RATE_LIMIT_MODULE_ID]?.answers ?? {};
  return resolveRateLimit(answers).storage === RATE_LIMIT_STORAGE.database;
}

function warnPerIsolate(ctx: Ctx, rateLimitApplied: boolean): void {
  if (ctx.manifest.modules[BACKEND_WORKERS_MODULE_ID] === undefined) return;
  if (sharesCounts(ctx, rateLimitApplied)) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.RATE_LIMIT_PER_ISOLATE,
    "auth: signInEmailLimit counts per Workers isolate, so the backend Worker does not enforce it; apply the rate-limit module with storage=database.",
  );
}

export function rateLimitApplied(ctx: Ctx): boolean {
  return ctx.manifest.modules[RATE_LIMIT_MODULE_ID] !== undefined;
}

async function authSpreads(ctx: Ctx): Promise<boolean | null> {
  if (!(await ctx.exists(AUTH_CONFIG_PATH))) return null;
  const auth = await ctx.read(AUTH_CONFIG_PATH);
  return auth.includes(AUTH_EMAIL_LIMIT_FILE.exported);
}

/** Deletes the plugin once auth.ts no longer spreads it, as the sign-in secrets file does. */
export async function removeEmailLimit(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(AUTH_EMAIL_LIMIT_PATH))) return;
  if ((await authSpreads(ctx)) === true) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_CONFIG_PATH} still spreads ${AUTH_EMAIL_LIMIT_FILE.exported}, so ${AUTH_EMAIL_LIMIT_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn it off.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn it off.`,
    );
    return;
  }
  await ctx.deleteFile(AUTH_EMAIL_LIMIT_PATH);
  await removeIfUnused(ctx, BACKEND_DIR, RATE_LIMIT_PACKAGE);
}

// An auth.ts the project edited is never rewritten, so the plugin may be
// written with nothing spreading it.
async function warnUnspread(ctx: Ctx): Promise<void> {
  if ((await authSpreads(ctx)) !== false) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `auth: ${AUTH_CONFIG_PATH} does not spread ${AUTH_EMAIL_LIMIT_FILE.exported}, so signInEmailLimit is not enforced; import it from "./${AUTH_EMAIL_LIMIT_FILE.file}" and add ...${AUTH_EMAIL_LIMIT_FILE.exported} to betterAuth's plugins.`,
  );
}

export interface EmailLimitWiring {
  readonly plan: EmailLimitPlan | null;
  /** Whether auth.ts spreads the plugin (limitsEmailSecrets). */
  readonly enabled: boolean;
  /** Whether the rate-limit module's rateLimiter is there to build on. */
  readonly rateLimit: boolean;
}

/** Writes or deletes auth-email-limit.ts; it is wholly anbase's, so always overwritten. */
export async function wireEmailLimit(
  ctx: Ctx,
  wiring: EmailLimitWiring,
): Promise<void> {
  if (wiring.plan === null || !wiring.enabled) {
    await removeEmailLimit(ctx);
    return;
  }
  // Installed with the file, so a sibling hook rewriting it installs nothing.
  if (!(await ctx.exists(AUTH_EMAIL_LIMIT_PATH))) {
    await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(RATE_LIMIT_PACKAGE)]);
  }
  await ctx.write(
    AUTH_EMAIL_LIMIT_PATH,
    emailLimitSource(wiring.plan, wiring.rateLimit),
    { overwrite: true },
  );
  await warnUnspread(ctx);
  warnPerIsolate(ctx, wiring.rateLimit);
}
