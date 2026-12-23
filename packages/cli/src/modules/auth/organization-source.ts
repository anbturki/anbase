import { sharedConfigSpecifier } from "../paths";
import type { OrganizationPlan } from "./answers";
import { AUTH_INVITATION_EMAIL_FILE } from "./invitation-email-source";
import { ORGANIZATION_AUDIT_FILE } from "./organization-audit";
import {
  ORGANIZATION_EXTENSION_IMPORT,
  ORGANIZATION_EXTENSION_SETUP,
  ORGANIZATION_HOOKS_OPEN,
  ORGANIZATION_ROLES_OPTION,
} from "./organization-extension";
import { AUTH_ORGANIZATION_FILE } from "./organization-files";
import {
  invitationOptions,
  invitationSetup,
  organizationHookEntries,
  organizationLimitConstant,
  organizationLimitOption,
  rolePermissions,
  usedPermissionSets,
} from "./organization-options";
import { ROLE_RANK_GUARD } from "./organization-role-guard";
import {
  PERSONAL_OWNER_FIELD,
  personalOrganizationSource,
} from "./personal-organization";
import { AUTH_MODEL } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { organizationSchemaOption } from "./schema-names-source";
import { sentLinksSpecifier } from "./sent-links";
import { includeIf, quotedList } from "./source";

function pluginsList(plan: OrganizationPlan): string {
  const personal = includeIf(
    plan.personalOrgOnSignUp,
    "  personalOrganization,\n",
  );
  return `export const ${AUTH_ORGANIZATION_FILE.exported} = [
  organizationPlugin,
  roleRankGuard,
${personal}  ...${ORGANIZATION_AUDIT_FILE.exported},
] as const;
`;
}

function importLines(plan: OrganizationPlan, scope: string): string {
  const invites = plan.invitations;
  const personal = plan.personalOrgOnSignUp;
  const betterAuthImports = personal
    ? "type AuthContext, type BetterAuthPlugin, getCurrentAdapter, type User"
    : "type AuthContext, type BetterAuthPlugin";
  const auditImports = personal
    ? [ORGANIZATION_AUDIT_FILE.personal, ORGANIZATION_AUDIT_FILE.exported]
    : [ORGANIZATION_AUDIT_FILE.exported];
  const lines = [
    `import { DEFAULT_MEMBERSHIP_GUARD } from "@anbase/auth";\n`,
    includeIf(invites, `import { loadEnv } from "@anbase/env";\n`),
    includeIf(personal, `import { createLogger } from "@anbase/logger";\n`),
    includeIf(
      invites || personal,
      `import { config } from "${sharedConfigSpecifier(scope)}";\n`,
    ),
    includeIf(
      invites,
      `import { pageUrl, SENT_LINKS } from "${sentLinksSpecifier(scope)}";\n`,
    ),
    `import { APIError, ${betterAuthImports} } from "better-auth";\n`,
    `import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";\n`,
    `import { organization } from "better-auth/plugins";\n`,
    `import {\n  ${usedPermissionSets(plan).join(",\n  ")},\n} from "better-auth/plugins/organization/access";\n`,
    includeIf(invites, `import { z } from "zod";\n`),
    ORGANIZATION_EXTENSION_IMPORT,
    includeIf(
      invites,
      `import { ${AUTH_INVITATION_EMAIL_FILE.exported} } from "./${AUTH_INVITATION_EMAIL_FILE.file}";\n`,
    ),
    `import { ${auditImports.join(", ")} } from "./${ORGANIZATION_AUDIT_FILE.file}";\n`,
  ];
  return lines.join("");
}

export interface OrganizationSourceOptions {
  readonly plan: OrganizationPlan;
  readonly names: SchemaNames;
  readonly scope: string;
  readonly webUrl: string;
}

/** The backend's organization plugin, imported by auth.ts. */
export function organizationSource(options: OrganizationSourceOptions): string {
  const { plan, scope } = options;
  const invites = plan.invitations;
  const invitationExpiry = includeIf(
    invites,
    `const INVITATION_EXPIRES_IN_SECONDS = ${plan.invitationExpiresInSeconds};\n`,
  );
  return `${importLines(plan, scope)}
// Highest first: the organization guard ranks a role by its position.
export const ORGANIZATION_ROLES = [${quotedList(plan.roles)}] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

// better-auth protects its creatorRole, while ranks go by position: the
// creator role is always the highest.
export const CREATOR_ROLE = ORGANIZATION_ROLES[0];

// better-auth stores several roles comma-joined.
export const ROLE_SEPARATOR = DEFAULT_MEMBERSHIP_GUARD.roleSeparator;

export const MEMBER_MODEL = "${AUTH_MODEL.member}";
const USER_MODEL = "${AUTH_MODEL.user}";
const INVITATION_MODEL = "${AUTH_MODEL.invitation}";
${includeIf(plan.personalOrgOnSignUp, `const ORGANIZATION_MODEL = "${AUTH_MODEL.organization}";\nconst PERSONAL_OWNER_FIELD = "${PERSONAL_OWNER_FIELD}";\n`)}
const MEMBERSHIP_LIMIT = ${plan.membershipLimit};
// better-auth takes a name of any length (routes/crud-org.mjs z.string().min(1)).
export const ORGANIZATION_NAME_MAX = ${plan.organizationNameMaxLength};

// Stable codes a client maps to its own copy (the error body's code).
export const ORGANIZATION_REFUSAL_CODE = {
  nameTooLong: "ORGANIZATION_NAME_TOO_LONG",
} as const;
${organizationLimitConstant(plan)}${invitationExpiry}
// better-auth's built-in permission sets, by rank. A role's set changes
// with auth.rolePermissionSets, its own permissions with auth.rolePermissions,
// or the whole role with rolePermissions in the auth extension file.
const ROLE_PERMISSIONS = {
${rolePermissions(plan)}} satisfies Record<OrganizationRole, unknown>;
${ORGANIZATION_EXTENSION_SETUP}
function refuse(
  status: ConstructorParameters<typeof APIError>[0],
  message: string,
): never {
  throw new APIError(status, { message });
}

function rolesIn(stored: string): string[] {
  return stored
    .split(ROLE_SEPARATOR)
    .map((role) => role.trim())
    .filter((role) => role !== "");
}

const RANKED_ROLES: readonly string[] = ORGANIZATION_ROLES;

function rankOf(role: string): number {
  return RANKED_ROLES.indexOf(role);
}

function assertOrganizationName(result: unknown, requested: unknown): void {
  const returned = field(field(result, "data"), "name");
  const name = typeof returned === "string" ? returned : requested;
  if (typeof name !== "string" || name.length <= ORGANIZATION_NAME_MAX) return;
  throw new APIError("BAD_REQUEST", {
    message: \`An organization name may have at most \${ORGANIZATION_NAME_MAX} characters.\`,
    code: ORGANIZATION_REFUSAL_CODE.nameTooLong,
  });
}

// better-auth also accepts its own owner, admin and member names whatever
// roles are configured.
function assertKnownRoles(roles: readonly string[]): void {
  const unknown = roles.filter((role) => rankOf(role) === -1);
  if (unknown.length) {
    refuse("BAD_REQUEST", \`Unknown organization role: \${unknown.join(", ")}.\`);
  }
}
${includeIf(invites, invitationSetup(options.webUrl))}
const organizationPlugin = organization({
  creatorRole: CREATOR_ROLE,
${ORGANIZATION_ROLES_OPTION}  membershipLimit: MEMBERSHIP_LIMIT,
${organizationLimitOption(plan)}${invitationOptions(plan)}${organizationSchemaOption(plan, options.names)}${ORGANIZATION_HOOKS_OPEN}${organizationHookEntries(plan)}  },
});
${ROLE_RANK_GUARD}${personalOrganizationSource(plan)}
${pluginsList(plan)}`;
}
