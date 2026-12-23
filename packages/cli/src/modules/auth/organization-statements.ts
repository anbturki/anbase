import type { PermissionSet } from "./role-permissions";

/**
 * better-auth's organization statement, mirrored from
 * plugins/organization/access/statement.mjs (defaultStatements): the
 * resources and actions its organization routes check. The generated roles
 * are built with that module's defaultAc, so tsc in the project refuses an
 * action better-auth drops; tests/auth-role-grants.test.ts compares this
 * copy with the installed better-auth.
 */
export const ORGANIZATION_RESOURCES = [
  "organization",
  "member",
  "invitation",
  "team",
  "ac",
] as const;
export type OrganizationResource = (typeof ORGANIZATION_RESOURCES)[number];

export const ORGANIZATION_STATEMENTS = {
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
} as const satisfies Record<OrganizationResource, readonly string[]>;

/** Actions per resource a role is granted, in better-auth's statement order. */
export type RoleStatements = Readonly<
  Partial<Record<OrganizationResource, readonly string[]>>
>;

/** The same module's ownerAc, adminAc and memberAc statements. */
export const PERMISSION_SET_STATEMENTS = {
  owner: ORGANIZATION_STATEMENTS,
  admin: {
    organization: ["update"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    team: ["create", "update", "delete"],
    ac: ["create", "read", "update", "delete"],
  },
  member: {
    organization: [],
    member: [],
    invitation: [],
    team: [],
    ac: ["read"],
  },
} as const satisfies Record<PermissionSet, RoleStatements>;

export const PERMISSION_SEPARATOR = ":";

export function isOrganizationResource(
  value: string,
): value is OrganizationResource {
  return ORGANIZATION_RESOURCES.some((resource) => resource === value);
}

/** Every `<resource>:<action>` a role's statements grant. */
export function grantedPermissions(statements: RoleStatements): string[] {
  return ORGANIZATION_RESOURCES.flatMap((resource) =>
    (statements[resource] ?? []).map(
      (action) => `${resource}${PERMISSION_SEPARATOR}${action}`,
    ),
  );
}
