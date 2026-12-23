import type { Ctx, Manifest } from "@anbase/scaffold";
import { AUDIT_DEFAULTS } from "../audit/answers";
import {
  APP_ROLE_DEFAULTS,
  OPTIONAL_ENV_NAME,
  OPTIONAL_ENV_NAME_FORMAT,
} from "../db/app-role-answers";
import {
  API_URL_ENV,
  BETTER_AUTH_URL_ENV,
  DATABASE_URL_ENV,
  WEB_APP_URL_ENV,
} from "../paths";
import { MAKE_ADMIN_PASSWORD_ENV } from "./admin";
import { AUTH_DEFAULTS } from "./defaults";
import {
  AUTH_COOKIE_DOMAIN_ENV,
  AUTH_PASSKEY_RP_ID_ENV,
  BETTER_AUTH_SECRET_ENV,
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
} from "./env";
import { MCP_RESOURCE_URL_ENV } from "./mcp-oauth-source";

/** The variable that multiplies every generated rate limit max, and its ceiling. */
export interface RateLimitScale {
  readonly env: string;
  readonly max: number;
}

export interface RateLimitScaleAnswers {
  rateLimitScaleEnv?: string;
  rateLimitScaleMax?: number;
}

export const RATE_LIMIT_SCALE_ENV_FORMAT = OPTIONAL_ENV_NAME_FORMAT;

/**
 * Every name the auth module itself already uses for something else. One
 * list, read by `rateLimitScaleEnvProblem` below and by this module's own
 * `remove()`, so the two can never disagree about what auth owns.
 */
export const AUTH_ENV_NAMES: readonly string[] = [
  BETTER_AUTH_SECRET_ENV,
  BETTER_AUTH_URL_ENV,
  AUTH_COOKIE_DOMAIN_ENV,
  AUTH_PASSKEY_RP_ID_ENV,
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
  WEB_APP_URL_ENV,
  API_URL_ENV,
  MCP_RESOURCE_URL_ENV,
  MAKE_ADMIN_PASSWORD_ENV,
];

// Names fixed by other modules rather than answer-configurable, so a static
// list cannot drift the way tracking a per-project answer value would.
const FIXED_PROJECT_ENV_NAMES = [
  "NODE_ENV",
  "PORT",
  "LOG_LEVEL",
  "TRUSTED_ORIGINS",
  DATABASE_URL_ENV,
] as const;

export function rateLimitScaleEnvProblem(value: string): string | undefined {
  if (![...AUTH_ENV_NAMES, ...FIXED_PROJECT_ENV_NAMES].includes(value)) {
    return undefined;
  }
  return `${value} already holds another setting; name a variable of its own, such as AUTH_RATE_LIMIT_SCALE`;
}

// Env names other applied modules chose through their own answers - read
// from the manifest, since a hand-picked list of their constants would miss
// a later rename and could never see a project-specific name.
function otherModuleEnvNames(manifest: Manifest): readonly string[] {
  const names: string[] = [];
  const db = manifest.modules.db?.answers;
  if (db !== undefined) {
    names.push(
      typeof db.appRolePasswordEnv === "string"
        ? db.appRolePasswordEnv
        : APP_ROLE_DEFAULTS.appRolePasswordEnv,
    );
    if (typeof db.migrationUrlEnv === "string" && db.migrationUrlEnv !== "") {
      names.push(db.migrationUrlEnv);
    }
  }
  const audit = manifest.modules.audit?.answers;
  if (audit !== undefined) {
    names.push(
      typeof audit.cursorKeyEnv === "string"
        ? audit.cursorKeyEnv
        : AUDIT_DEFAULTS.cursorKeyEnv,
    );
  }
  return names;
}

/**
 * The answer spec's `check`: refuses every name this module already uses,
 * plus (when a manifest is available, i.e. for the actual `--answer` or
 * recorded-answer gate, not the bare format read-back used to remove an old
 * value) every env var name another applied module already owns.
 */
export function rateLimitScaleEnvCheck(
  value: string,
  manifest?: Manifest,
): string | undefined {
  const problem = rateLimitScaleEnvProblem(value);
  if (problem !== undefined) return problem;
  if (manifest === undefined) return undefined;
  if (!otherModuleEnvNames(manifest).includes(value)) return undefined;
  return `${value} already holds another module's setting; name a variable of its own, such as AUTH_RATE_LIMIT_SCALE`;
}

/** The variable the answer names, checked; empty names none. */
export function rateLimitScaleEnv(value: unknown): string {
  const env = value ?? AUTH_DEFAULTS.rateLimitScaleEnv;
  if (typeof env !== "string" || !OPTIONAL_ENV_NAME.test(env)) {
    throw new Error(
      `auth: rateLimitScaleEnv must be ${RATE_LIMIT_SCALE_ENV_FORMAT}, not ${String(value)}.`,
    );
  }
  const problem = rateLimitScaleEnvProblem(env);
  if (problem !== undefined) {
    throw new Error(`auth: rateLimitScaleEnv: ${problem}.`);
  }
  return env;
}

/** Lists the variable in .env.example, and drops the one an earlier answer named. */
export async function syncRateLimitScaleEnv(
  ctx: Ctx,
  scale: RateLimitScale | undefined,
  recorded: RateLimitScaleAnswers,
): Promise<void> {
  const previous = rateLimitScaleEnv(recorded.rateLimitScaleEnv);
  if (previous !== "" && previous !== scale?.env) {
    await ctx.removeEnv([previous]);
  }
  if (scale === undefined) return;
  await ctx.addEnv({
    [scale.env]: {
      description: `Whole number from 1 to ${scale.max} multiplying every auth rate limit max (windows stay); empty keeps the generated limits`,
      value: "",
    },
  });
}

export async function removeRateLimitScaleEnv(
  ctx: Ctx,
  answers: RateLimitScaleAnswers,
): Promise<void> {
  const env = rateLimitScaleEnv(answers.rateLimitScaleEnv);
  if (env !== "") await ctx.removeEnv([env]);
}
