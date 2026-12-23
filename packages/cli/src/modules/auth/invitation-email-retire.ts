import type { Ctx } from "@anbase/scaffold";
import { upgradeApplyLine } from "../answer-flag";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { AUTH_MODULE_ID } from "./files";
import {
  AUTH_INVITATION_EMAIL_FILE,
  AUTH_INVITATION_EMAIL_PATH,
  type InvitationEmailSourceOptions,
  invitationEmailCandidates,
  invitationEmailSource,
} from "./invitation-email-source";
import { AUTH_ORGANIZATION_FILE } from "./organization-files";
import { retire } from "./retired-files";

const AUTH_ORGANIZATION_PATH = `${BACKEND_DIR}/src/lib/${AUTH_ORGANIZATION_FILE.file}.ts`;

async function organizationStillSends(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_ORGANIZATION_PATH))) return false;
  const organization = await ctx.read(AUTH_ORGANIZATION_PATH);
  return organization.includes(AUTH_INVITATION_EMAIL_FILE.file);
}

/**
 * With invitations off, the invitation email goes while unedited, once
 * auth-organization.ts no longer imports it (`anbase upgrade` rewrites that).
 */
export async function retireInvitationEmail(
  ctx: Ctx,
  recorded: InvitationEmailSourceOptions,
): Promise<void> {
  if (!(await ctx.exists(AUTH_INVITATION_EMAIL_PATH))) return;
  if (await organizationStillSends(ctx)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_ORGANIZATION_PATH} still imports ${AUTH_INVITATION_EMAIL_FILE.file}, so ${AUTH_INVITATION_EMAIL_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to move both.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to move both.`,
    );
    return;
  }
  await retire(
    ctx,
    AUTH_INVITATION_EMAIL_PATH,
    {
      recorded: () => [invitationEmailSource(recorded)],
      fromFile: invitationEmailCandidates,
    },
    "nothing sends organization invitations any more",
  );
}
