import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import {
  BACKEND_DIR,
  CLIENT_DIR,
  sharedPackage,
  workspaceSpec,
} from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  type ApiKeyPlan,
  resolveApiKeys,
  resolveOrganizations,
} from "./answers";
import {
  API_KEY_VERIFIER_FILE,
  apiKeyVerifierSource,
} from "./api-key-verifier-source";
import { AUTH_API_KEYS_FILE, apiKeysSource } from "./api-keys";
import { EMAIL_PACKAGE } from "./auth-email-source";
import { API_KEY_PACKAGE } from "./better-auth";
import { addLockstepPlugins } from "./better-auth-lockstep";
import type { AuthConfigOptions } from "./config-options";
import {
  AUTH_INVITATION_EMAIL_PATH,
  invitationEmailSource,
  organizationNoun,
} from "./invitation-email-source";
import {
  INVITATION_ACTIONS,
  invitationPageSource,
} from "./invitation-page-source";
import type { AuthAnswers } from "./module-answers";
import {
  auditPresent,
  ORGANIZATION_AUDIT_PATH,
  wireOrganizationAudit,
} from "./organization-audit-wiring";
import {
  AUTH_ORGANIZATION_FILE,
  INVITATION_ACTIONS_PATH,
  ORGANIZATION_GUARD_FILE,
} from "./organization-files";
import { organizationGuardSource } from "./organization-guard-source";
import { organizationSource } from "./organization-source";
import type { SchemaNames } from "./schema-names";
import { invitationPagePath } from "./sent-links";
import { writeUnlessCustomised } from "./write-once";

export const AUTH_ORGANIZATION_PATH = `${BACKEND_DIR}/src/lib/${AUTH_ORGANIZATION_FILE.file}.ts`;
export const ORGANIZATION_GUARD_PATH = `${BACKEND_DIR}/src/lib/${ORGANIZATION_GUARD_FILE.file}.ts`;
export const AUTH_API_KEYS_PATH = `${BACKEND_DIR}/src/lib/${AUTH_API_KEYS_FILE.file}.ts`;
export const API_KEY_VERIFIER_PATH = `${BACKEND_DIR}/src/lib/${API_KEY_VERIFIER_FILE.file}.ts`;

export async function writeOrganizationFiles(
  ctx: Ctx,
  options: AuthConfigOptions,
  prefix: string,
): Promise<void> {
  const plan = options.organizations;
  if (plan === null) return;
  await writeUnlessCustomised(
    ctx,
    AUTH_ORGANIZATION_PATH,
    organizationSource({
      plan,
      names: options.names,
      scope: ctx.scope,
      webUrl: options.urls.web,
    }),
  );
  await writeUnlessCustomised(
    ctx,
    ORGANIZATION_GUARD_PATH,
    organizationGuardSource(),
  );
  await wireOrganizationAudit(ctx, plan, auditPresent(ctx));
  if (!plan.invitations) return;
  await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(EMAIL_PACKAGE)]);
  await writeUnlessCustomised(
    ctx,
    AUTH_INVITATION_EMAIL_PATH,
    invitationEmailSource({
      locale: options.emailSignIn.locale,
      noun: organizationNoun(options.names),
      nounAr: plan.organizationNounAr,
      nameMaxLength: plan.organizationNameMaxLength,
      darkMode: options.emailSignIn.darkMode,
      text: options.emailSignIn.text,
    }),
  );
  await ctx.bunAdd(CLIENT_DIR, [workspaceSpec(sharedPackage(ctx.scope))]);
  await writeUnlessCustomised(
    ctx,
    invitationPagePath(prefix),
    invitationPageSource(ctx.scope),
  );
  await writeUnlessCustomised(ctx, INVITATION_ACTIONS_PATH, INVITATION_ACTIONS);
}

export async function writeApiKeyFiles(
  ctx: Ctx,
  plan: ApiKeyPlan | null,
  names: SchemaNames,
): Promise<void> {
  if (plan === null) return;
  await writeUnlessCustomised(
    ctx,
    AUTH_API_KEYS_PATH,
    apiKeysSource(plan, names),
  );
  await writeUnlessCustomised(
    ctx,
    API_KEY_VERIFIER_PATH,
    apiKeyVerifierSource(plan),
  );
}

export async function addOptionalPackages(
  ctx: Ctx,
  options: AuthConfigOptions,
): Promise<void> {
  if (options.organizations !== null || options.apiKeys !== null) {
    await ctx.bunAdd(BACKEND_DIR, [anbaseSpec("@anbase/auth")]);
  }
  if (options.apiKeys === null) return;
  await addLockstepPlugins(ctx, [
    { workspace: BACKEND_DIR, plugins: [API_KEY_PACKAGE] },
    { workspace: CLIENT_DIR, plugins: [API_KEY_PACKAGE] },
  ]);
}

export async function removeOptionalFiles(
  ctx: Ctx,
  answers: AuthAnswers,
  prefix: string,
): Promise<void> {
  const organizations = resolveOrganizations(answers);
  const apiKeys = resolveApiKeys(answers, ctx.appName);
  await ctx.deleteFile(AUTH_ORGANIZATION_PATH);
  await ctx.deleteFile(ORGANIZATION_GUARD_PATH);
  await ctx.deleteFile(ORGANIZATION_AUDIT_PATH);
  await ctx.deleteFile(invitationPagePath(prefix));
  await ctx.deleteFile(INVITATION_ACTIONS_PATH);
  await ctx.deleteFile(AUTH_INVITATION_EMAIL_PATH);
  await ctx.deleteFile(AUTH_API_KEYS_PATH);
  await ctx.deleteFile(API_KEY_VERIFIER_PATH);
  if (organizations === null && apiKeys === null) return;
  await ctx.bunRemove(BACKEND_DIR, ["@anbase/auth"]);
  if (apiKeys !== null) {
    await ctx.bunRemove(BACKEND_DIR, [API_KEY_PACKAGE]);
    await ctx.bunRemove(CLIENT_DIR, [API_KEY_PACKAGE]);
  }
  warn(
    ctx,
    MODULE_WARNING_CODE.DATA_KEPT,
    "auth: removed the organization and API key code; their tables and rows stay in the database until a migration drops them.",
  );
}
