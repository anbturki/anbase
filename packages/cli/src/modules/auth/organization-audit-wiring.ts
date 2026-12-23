import type { Ctx } from "@anbase/scaffold";
import { resolveOrganizationAudit } from "../audit/auth-events";
import { AUDIT_MODULE_ID } from "../audit/module-id";
import { BACKEND_DIR } from "../paths";
import type { OrganizationPlan } from "./answers";
import {
  ORGANIZATION_AUDIT_FILE,
  organizationAuditSource,
} from "./organization-audit";

export const ORGANIZATION_AUDIT_PATH = `${BACKEND_DIR}/src/lib/${ORGANIZATION_AUDIT_FILE.file}.ts`;

export function auditPresent(ctx: Ctx): boolean {
  return ctx.manifest.modules[AUDIT_MODULE_ID] !== undefined;
}

// Wholly generated, so adding or removing the audit module rewrites it
// without touching the project's auth-organization.ts.
export async function wireOrganizationAudit(
  ctx: Ctx,
  organizations: OrganizationPlan | null,
  audited: boolean,
): Promise<void> {
  if (organizations === null) return;
  const auditAnswers = ctx.manifest.modules[AUDIT_MODULE_ID]?.answers ?? {};
  const plan = audited ? resolveOrganizationAudit(auditAnswers) : null;
  await ctx.write(
    ORGANIZATION_AUDIT_PATH,
    organizationAuditSource(plan, ctx.scope),
    {
      overwrite: true,
    },
  );
}
