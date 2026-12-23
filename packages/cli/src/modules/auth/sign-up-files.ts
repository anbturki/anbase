import type { Ctx } from "@anbase/scaffold";
import { upgradeApplyLine } from "../answer-flag";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { resolveSignUp } from "./access-answers";
import type { AccessFilesInput } from "./access-files";
import { resolveAuthExtensions } from "./extension-files";
import {
  AUTH_CONFIG_PATH,
  AUTH_MODULE_ID,
  AUTH_SERVER_TRUST_FILE,
  AUTH_SIGN_UP_FILE,
} from "./files";
import { AUTH_METHOD, enabledMethods } from "./methods";
import { retire } from "./retired-files";
import { SIGN_UP_POLICY } from "./sets";
import { serverTrustSource, signUpCandidates, signUpSource } from "./sign-up";

export const AUTH_SIGN_UP_PATH = `${BACKEND_DIR}/src/lib/${AUTH_SIGN_UP_FILE.file}.ts`;
export const AUTH_SERVER_TRUST_PATH = `${BACKEND_DIR}/src/lib/${AUTH_SERVER_TRUST_FILE.file}.ts`;

function warnIfInviteAdmitsNobody(
  ctx: Ctx,
  input: AccessFilesInput,
  invitations: boolean,
): void {
  if (resolveSignUp(input.answers) !== SIGN_UP_POLICY.invite) return;
  if (invitations) return;
  if (resolveAuthExtensions(input.answers).backend) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.SIGN_UP_ADMINS_ONLY,
    "auth: signUp=invite admits only admins here: there are no organization invitations and no extension file for allowSignUp.",
  );
}

async function authStillSpreadsSignUp(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_CONFIG_PATH))) return false;
  return (await ctx.read(AUTH_CONFIG_PATH)).includes(
    AUTH_SIGN_UP_FILE.exported,
  );
}

/**
 * Back to open sign-up, the policy goes once auth.ts stops spreading it:
 * `anbase upgrade` rewrites auth.ts, `add --force` keeps one it cannot tell
 * from the project's own.
 */
async function retireSignUpFile(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(AUTH_SIGN_UP_PATH))) return;
  if (await authStillSpreadsSignUp(ctx)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_CONFIG_PATH} still spreads ${AUTH_SIGN_UP_FILE.exported}, so ${AUTH_SIGN_UP_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to open sign-up.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to open sign-up.`,
    );
    return;
  }
  await retire(
    ctx,
    AUTH_SIGN_UP_PATH,
    { recorded: signUpCandidates, fromFile: () => [] },
    "auth.signUp is open, so nothing imports it",
  );
}

/** The policy is anbase's, rewritten from the answers; the project's rules live in allowSignUp. */
export async function writeSignUpFiles(
  ctx: Ctx,
  input: AccessFilesInput,
): Promise<void> {
  await ctx.write(AUTH_SERVER_TRUST_PATH, serverTrustSource(), {
    overwrite: true,
  });
  const policy = resolveSignUp(input.answers);
  if (policy === SIGN_UP_POLICY.open) {
    await retireSignUpFile(ctx);
    return;
  }
  const invitations = input.organizations?.invitations === true;
  const password = enabledMethods(input.answers).has(AUTH_METHOD.password);
  await ctx.write(
    AUTH_SIGN_UP_PATH,
    signUpSource({ policy, invitations, password }),
    { overwrite: true },
  );
  warnIfInviteAdmitsNobody(ctx, input, invitations);
}
