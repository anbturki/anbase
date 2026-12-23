import { WEB_APP_URL_ENV } from "../paths";
import type { OrganizationPlan } from "./answers";
import { AUTH_INVITATION_EMAIL_FILE } from "./invitation-email-source";
import { composedHook, storedRole } from "./organization-extension";
import {
  ORGANIZATION_RESOURCES,
  type RoleStatements,
} from "./organization-statements";
import { personalGuard } from "./personal-organization";
import { PERMISSION_SET, PERMISSION_SET_EXPORT } from "./role-permissions";
import { INVITATION_LINK_KEY } from "./sent-links";

// better-auth/plugins/organization/access: the access controller over its
// default statement, whose newRole types each action against it.
const ACCESS_CONTROL_EXPORT = "defaultAc";

/** The names the organization file imports from better-auth's access module. */
export function usedPermissionSets(plan: OrganizationPlan): string[] {
  const exports = plan.roles.map((role, rank) => {
    if (plan.rolePermissions.has(role)) return ACCESS_CONTROL_EXPORT;
    const set = plan.permissionSets[rank] ?? PERMISSION_SET.member;
    return PERMISSION_SET_EXPORT[set];
  });
  return [...new Set(exports)].sort();
}

function customRole(statements: RoleStatements): string {
  const lines = ORGANIZATION_RESOURCES.filter(
    (resource) => statements[resource] !== undefined,
  ).map((resource) => {
    const actions = (statements[resource] ?? [])
      .map((action) => `"${action}"`)
      .join(", ");
    return `    ${resource}: [${actions}],\n`;
  });
  return `${ACCESS_CONTROL_EXPORT}.newRole({\n${lines.join("")}  })`;
}

function objectKey(name: string): string {
  return /^[a-z][a-z0-9]*$/i.test(name) ? name : `"${name}"`;
}

function roleValue(plan: OrganizationPlan, role: string, rank: number): string {
  const statements = plan.rolePermissions.get(role);
  if (statements !== undefined) return customRole(statements);
  const set = plan.permissionSets[rank] ?? PERMISSION_SET.member;
  return PERMISSION_SET_EXPORT[set];
}

export function rolePermissions(plan: OrganizationPlan): string {
  return plan.roles
    .map(
      (role, rank) => `  ${objectKey(role)}: ${roleValue(plan, role, rank)},\n`,
    )
    .join("");
}

export function invitationSetup(webUrl: string): string {
  return `
const LOCAL_WEB_APP_URL = "${webUrl}";

const env = loadEnv(
  z.object({
    ${WEB_APP_URL_ENV}: z.union([z.url(), z.literal("")]).optional(),
  }),
);

// Invitation links point at the web app, so a deployed backend without its
// URL fails at startup instead of mailing links to the local default.
function webAppUrl(): string {
  if (env.${WEB_APP_URL_ENV}) return env.${WEB_APP_URL_ENV};
  if (config.env.isProduction) {
    throw new Error("${WEB_APP_URL_ENV} must be set in production: invitation links point at it.");
  }
  return LOCAL_WEB_APP_URL;
}

const WEB_APP_URL = webAppUrl();

// A page on the web origin (SENT_LINKS), never the api mount.
function invitationUrl(invitationId: string): string {
  const link = SENT_LINKS.${INVITATION_LINK_KEY};
  const url = new URL(pageUrl("${INVITATION_LINK_KEY}", WEB_APP_URL));
  url.searchParams.set(link.query, invitationId);
  return url.toString();
}
`;
}

export function invitationOptions(plan: OrganizationPlan): string {
  if (!plan.invitations) return "";
  return `  invitationExpiresIn: INVITATION_EXPIRES_IN_SECONDS,
  // Accepting or declining by id needs a verified email address.
  requireEmailVerificationOnInvitation: true,
  sendInvitationEmail: async ({ id, email, organization, inviter, role }) =>
    ${AUTH_INVITATION_EMAIL_FILE.exported}(email, {
      organizationName: organization.name,
      inviterName: inviter.user.name,
      role,
      url: invitationUrl(id),
    }),
`;
}

// 0, the default, leaves better-auth's own: no limit.
export function organizationLimitConstant(plan: OrganizationPlan): string {
  if (plan.organizationLimit === 0) return "";
  return `// better-auth counts every organization the user belongs to.
const ORGANIZATION_LIMIT = ${plan.organizationLimit};
`;
}

export function organizationLimitOption(plan: OrganizationPlan): string {
  if (plan.organizationLimit === 0) return "";
  return "  organizationLimit: ORGANIZATION_LIMIT,\n";
}

function hookArgs(plan: OrganizationPlan, subject: string): string {
  const guarded = plan.personalOrgOnSignUp && plan.personalOrgProtection;
  return guarded ? `{ ${subject}, organization }` : `{ ${subject} }`;
}

// Accepting an invitation adds a member without beforeAddMember
// (routes/crud-invites.mjs acceptInvitation runs beforeAcceptInvitation, then
// creates the member row itself), so an invitation made before protection was
// on is refused here.
function acceptHook(plan: OrganizationPlan): string {
  const guard = personalGuard(plan, "invite");
  if (guard === "") return "";
  return composedHook("beforeAcceptInvitation", "{ organization }", guard);
}

function deleteHook(plan: OrganizationPlan): string {
  const guard = personalGuard(plan, "delete");
  if (guard === "") return "";
  return composedHook("beforeDeleteOrganization", "{ organization }", guard);
}

function invitationHook(plan: OrganizationPlan): string {
  if (plan.invitations) {
    return composedHook(
      "beforeCreateInvitation",
      hookArgs(plan, "invitation"),
      `${personalGuard(plan, "invite")}      assertKnownRoles(rolesIn(${storedRole("invitation.role")}));\n`,
    );
  }
  return `    beforeCreateInvitation: async () => {
      refuse("FORBIDDEN", "Invitations are turned off.");
    },
`;
}

// The project's hook may return a new name, so the stored one is checked.
const NAME_HOOKS = ["beforeCreateOrganization", "beforeUpdateOrganization"];

function nameHooks(): string {
  return NAME_HOOKS.map((name) =>
    composedHook(
      name,
      "{ organization }",
      "      assertOrganizationName(result, organization.name);\n",
    ),
  ).join("");
}

export function organizationHookEntries(plan: OrganizationPlan): string {
  const addMember = composedHook(
    "beforeAddMember",
    hookArgs(plan, "member"),
    `${personalGuard(plan, "invite")}      assertKnownRoles(rolesIn(${storedRole("member.role")}));\n`,
  );
  const updateRole = composedHook(
    "beforeUpdateMemberRole",
    "{ newRole }",
    `      assertKnownRoles(rolesIn(${storedRole("newRole")}));\n`,
  );
  return `${nameHooks()}${invitationHook(plan)}${addMember}${deleteHook(plan)}${acceptHook(plan)}${updateRole}`;
}
