import type { Ctx } from "@anbase/scaffold";
import { HEALTH_ANSWER_KEYS, recordedHealthPathUnder } from "../backend/health";
import { BACKEND_MODULE_ID } from "../backend/module-id";
import { API_MOUNT } from "../paths";
import type { AccessAnswers } from "./access-answers";
import type { ApiKeyAnswers, OrganizationAnswers } from "./answers";
import type { EmailLimitAnswers } from "./email-limit";
import type { EmailSignInAnswers } from "./email-sign-in";
import type { AuthExtensionAnswers } from "./extension-files";
import { AUTH_MODULE_ID } from "./files";
import type { McpOAuthAnswers } from "./mcp-oauth-plan";
import type { AuthMethod } from "./methods";
import type { PasskeyAnswers } from "./passkey-answers";
import type { SchemaNameAnswers } from "./schema-names";
import type { SecurityAnswers } from "./security";
import {
  DEFAULT_PUBLISHED_PREFIX,
  isUnderApiMount,
  PUBLISHED_PREFIX_PATTERN,
} from "./sent-links";
import type { SignInSecretsAnswers } from "./sign-in-secrets";

export interface AuthAnswers
  extends Record<string, unknown>,
    OrganizationAnswers,
    ApiKeyAnswers,
    SecurityAnswers,
    EmailSignInAnswers,
    EmailLimitAnswers,
    SignInSecretsAnswers,
    SchemaNameAnswers,
    McpOAuthAnswers,
    AccessAnswers,
    PasskeyAnswers,
    AuthExtensionAnswers {
  methods?: readonly AuthMethod[];
  publishedPrefix?: string;
}

export function publishedPrefix(answers: AuthAnswers): string {
  const prefix = answers.publishedPrefix ?? DEFAULT_PUBLISHED_PREFIX;
  if (!PUBLISHED_PREFIX_PATTERN.test(prefix) || isUnderApiMount(prefix)) {
    throw new Error(
      `auth: publishedPrefix must be a lowercase path like ${DEFAULT_PUBLISHED_PREFIX} outside ${API_MOUNT}, not "${prefix}".`,
    );
  }
  return prefix;
}

// The backend's health route must stay reachable outside the published links.
export function checkPrefixClearOfHealthPath(ctx: Ctx, prefix: string): void {
  const covered = recordedHealthPathUnder(ctx, prefix);
  if (covered === undefined) return;
  throw new Error(
    `${AUTH_MODULE_ID}: publishedPrefix ${prefix} covers the backend health path ${covered}; pick another prefix, or move the health route with --answer ${BACKEND_MODULE_ID}.${HEALTH_ANSWER_KEYS.path}=<path>.`,
  );
}

export function recordedAnswers(ctx: Ctx): AuthAnswers {
  return ctx.manifest.modules.auth?.answers ?? {};
}
