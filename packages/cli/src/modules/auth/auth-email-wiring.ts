import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { BACKEND_DIR } from "../paths";
import { type OrganizationPlan, resolveOrganizations } from "./answers";
import {
  authEmailReal,
  authEmailStub,
  EMAIL_PACKAGE,
} from "./auth-email-source";
import {
  limitsEmailSecrets,
  rateLimitApplied,
  resolveEmailLimit,
  wireEmailLimit,
} from "./email-limit";
import { enabledEmailPlugins } from "./email-plugins";
import {
  type EmailSignInPlan,
  isCombined,
  resolveEmailSignIn,
} from "./email-sign-in";
import { signInEmailSource } from "./email-sign-in-source";
import { AUTH_EMAIL_FILE } from "./files";
import { enabledMethods } from "./methods";
import type { AuthAnswers } from "./module-answers";
import { AUTH_SIGN_IN_EMAIL_PATH } from "./retired-files";
import { writeUnlessCustomised } from "./write-once";

export const AUTH_EMAIL_PATH = `${BACKEND_DIR}/src/lib/${AUTH_EMAIL_FILE}.ts`;

// The `email` module's own path, re-declared rather than imported - CLI
// modules stay self-contained, matching every other cross-module check in
// this codebase (posthog's own existence check on BACKEND_DIR, not a shared
// constant).
export const EMAIL_PORT_PATH = `${BACKEND_DIR}/src/lib/email.ts`;

// Invitations are emailed through the same file as the sign-in codes and links.
export function sendsAuthEmail(answers: AuthAnswers): boolean {
  if (enabledEmailPlugins(enabledMethods(answers)).length > 0) return true;
  return sendsInvitations(resolveOrganizations(answers));
}

export function sendsInvitations(
  organizations: OrganizationPlan | null,
): boolean {
  return organizations?.invitations === true;
}

export function combinesEmail(answers: AuthAnswers): boolean {
  return isCombined(resolveEmailSignIn(answers, enabledMethods(answers)));
}

// Invitations and the combined sign-in message go out rendered through
// deliverAuthEmail, and a sign-in email file still on disk (kept, edited, after
// a switch back to separate) imports it, so it stays exported until it goes.
export async function sendsRenderedEmail(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<boolean> {
  if (combinesEmail(answers)) return true;
  if (sendsInvitations(resolveOrganizations(answers))) return true;
  return await ctx.exists(AUTH_SIGN_IN_EMAIL_PATH);
}

/** What the email module and the rate-limit module provide, off when either is being removed. */
export interface AuthEmailSiblings {
  readonly email: boolean;
  readonly rateLimit: boolean;
}

async function presentSiblings(ctx: Ctx): Promise<AuthEmailSiblings> {
  return {
    email: await ctx.exists(EMAIL_PORT_PATH),
    rateLimit: rateLimitApplied(ctx),
  };
}

export async function wireAuthEmail(
  ctx: Ctx,
  answers: AuthAnswers,
  siblings?: AuthEmailSiblings,
): Promise<void> {
  const sends = sendsAuthEmail(answers);
  const present = siblings ?? (await presentSiblings(ctx));
  const plan = resolveEmailLimit(answers);
  await wireEmailLimit(ctx, {
    plan,
    enabled: limitsEmailSecrets(answers),
    rateLimit: present.rateLimit,
  });
  if (!sends) return;
  const rendered = await sendsRenderedEmail(ctx, answers);
  const source = present.email
    ? authEmailReal(rendered)
    : authEmailStub(ctx.scope, rendered);
  await ctx.write(AUTH_EMAIL_PATH, source, { overwrite: true });
}

export async function writeSignInEmail(
  ctx: Ctx,
  plan: EmailSignInPlan,
): Promise<void> {
  if (!isCombined(plan)) return;
  await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(EMAIL_PACKAGE)]);
  await writeUnlessCustomised(
    ctx,
    AUTH_SIGN_IN_EMAIL_PATH,
    signInEmailSource({
      appName: ctx.appName,
      expiresInSeconds: plan.expiresInSeconds,
      codeInSubject: plan.codeInSubject,
      darkMode: plan.darkMode,
      text: plan.text,
      locale: plan.locale,
      codeLength: plan.codeLength,
    }),
  );
}
