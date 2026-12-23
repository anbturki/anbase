import type { AnswerSpec } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";
import {
  grantedPermissions,
  isOrganizationResource,
  ORGANIZATION_RESOURCES,
  ORGANIZATION_STATEMENTS,
  type OrganizationResource,
  PERMISSION_SEPARATOR,
  PERMISSION_SET_STATEMENTS,
  type RoleStatements,
} from "./organization-statements";
import {
  PERMISSION_SET,
  type PermissionSet,
  ROLE_NAME,
} from "./role-permissions";

const PERMISSION_JOINER = "+";
const WORD = "[a-z]+";
const PERMISSION = `${WORD}${PERMISSION_SEPARATOR}${WORD}`;
const ENTRY = `${ROLE_NAME}=${PERMISSION}(?:\\${PERMISSION_JOINER}${PERMISSION})*`;
const ENTRY_LIST = new RegExp(`^(?:${ENTRY}(?:,${ENTRY})*)?$`);
const FORMAT =
  "empty or a comma-separated list of <role>=<resource>:<action> entries, several permissions of one role joined with +";

export const ROLE_PERMISSIONS_SPEC: AnswerSpec = {
  kind: "text",
  pattern: ENTRY_LIST,
  format: FORMAT,
  description: `better-auth permissions per role, one by one, e.g. editor=organization:update+invitation:create+member:create. A role named here gets exactly these and nothing from rolePermissionSets, which may not name it too. Resources and actions: ${grantedPermissions(ORGANIZATION_STATEMENTS).join(", ")}. A role may not hold a permission a role above it lacks (default: empty, every role from rolePermissionSets).`,
  default: AUTH_DEFAULTS.rolePermissions,
};

function fail(message: string): never {
  throw new Error(`auth: rolePermissions ${message}`);
}

function checkedAction(role: string, permission: string): OrganizationResource {
  const [resource = "", action = ""] = permission.split(PERMISSION_SEPARATOR);
  if (!isOrganizationResource(resource)) {
    fail(
      `gives ${role} ${permission}; ${resource} is not a resource, use one of ${ORGANIZATION_RESOURCES.join(", ")}.`,
    );
  }
  const actions: readonly string[] = ORGANIZATION_STATEMENTS[resource];
  if (!actions.includes(action)) {
    fail(
      `gives ${role} ${permission}; ${resource} takes ${actions.join(", ")}.`,
    );
  }
  return resource;
}

function parseStatements(role: string, text: string): RoleStatements {
  const granted = new Map<OrganizationResource, string[]>();
  for (const permission of text.split(PERMISSION_JOINER)) {
    const resource = checkedAction(role, permission);
    const action = permission.slice(resource.length + 1);
    const actions = granted.get(resource) ?? [];
    if (actions.includes(action))
      fail(`gives ${role} ${permission} more than once.`);
    granted.set(resource, [...actions, action]);
  }
  const statements: Partial<Record<OrganizationResource, readonly string[]>> =
    {};
  for (const resource of ORGANIZATION_RESOURCES) {
    const actions = granted.get(resource);
    if (actions === undefined) continue;
    const statement: readonly string[] = ORGANIZATION_STATEMENTS[resource];
    statements[resource] = statement.filter((action) =>
      actions.includes(action),
    );
  }
  return statements;
}

function parseEntries(
  text: string,
  roles: readonly string[],
): Map<string, RoleStatements> {
  const chosen = new Map<string, RoleStatements>();
  if (text === "") return chosen;
  for (const entry of text.split(",")) {
    const [role = "", permissions = ""] = entry.split("=");
    if (!roles.includes(role))
      fail(`names ${role}, which is not one of roles (${roles.join(", ")}).`);
    if (chosen.has(role)) fail(`names ${role} more than once.`);
    chosen.set(role, parseStatements(role, permissions));
  }
  return chosen;
}

/** The roles given their own permissions, keyed by role, in no set order. */
export function resolveRolePermissions(
  value: unknown,
  roles: readonly string[],
): Map<string, RoleStatements> {
  const text = value ?? AUTH_DEFAULTS.rolePermissions;
  if (typeof text !== "string" || !ENTRY_LIST.test(text))
    fail(`must be ${FORMAT}, not ${String(value)}.`);
  return parseEntries(text, roles);
}

export interface RoleGrants {
  readonly roles: readonly string[];
  readonly sets: readonly PermissionSet[];
  readonly custom: ReadonlyMap<string, RoleStatements>;
}

function grantOf(grants: RoleGrants, rank: number): string[] {
  const role = grants.roles[rank] ?? "";
  const custom = grants.custom.get(role);
  if (custom !== undefined) return grantedPermissions(custom);
  const set = grants.sets[rank] ?? PERMISSION_SET.member;
  return grantedPermissions(PERMISSION_SET_STATEMENTS[set]);
}

/**
 * The role-rank guard lets a role manage those below it, so a role holding a
 * permission a role above it lacks could act past its rank's intent. Pairs of
 * two canned sets are rolePermissionSets' own check.
 */
export function assertCustomGrantsRanked(grants: RoleGrants): void {
  grants.roles.forEach((role, rank) => {
    if (rank === 0) return;
    const own = grantOf(grants, rank);
    grants.roles.slice(0, rank).forEach((above, aboveRank) => {
      const bothCanned = !grants.custom.has(role) && !grants.custom.has(above);
      if (bothCanned) return;
      const held = grantOf(grants, aboveRank);
      const missing = own.filter((permission) => !held.includes(permission));
      if (missing.length) {
        fail(
          `gives ${role} ${missing.join(PERMISSION_JOINER)}, which ${above} above it does not have.`,
        );
      }
    });
  });
}
