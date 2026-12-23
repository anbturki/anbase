import type { AnswerSpec } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";

/**
 * better-auth's built-in organization permission sets
 * (plugins/organization/access/statement.mjs: ownerAc, adminAc, memberAc),
 * strongest first.
 */
export const PERMISSION_SETS = ["owner", "admin", "member"] as const;
export type PermissionSet = (typeof PERMISSION_SETS)[number];

export const PERMISSION_SET = {
  owner: "owner",
  admin: "admin",
  member: "member",
} as const satisfies Record<PermissionSet, PermissionSet>;

export const PERMISSION_SET_EXPORT = {
  owner: "ownerAc",
  admin: "adminAc",
  member: "memberAc",
} as const satisfies Record<PermissionSet, string>;

export const ROLE_NAME = "[a-z][a-z0-9_-]{0,31}";
const ENTRY = `${ROLE_NAME}=(?:${PERMISSION_SETS.join("|")})`;
const ENTRY_LIST = new RegExp(`^(?:${ENTRY}(?:,${ENTRY})*)?$`);
const FORMAT = `empty or a comma-separated list of <role>=<set> entries, each set one of ${PERMISSION_SETS.join(", ")}`;

export const ROLE_PERMISSION_SETS_SPEC: AnswerSpec = {
  kind: "text",
  pattern: ENTRY_LIST,
  format: FORMAT,
  description:
    "better-auth permission set per role, e.g. owner=owner,editor=member,viewer=member. A role left out keeps its set by rank: the first role owner, the last member, any between admin. A role may not get a stronger set than a role above it, and a role named in rolePermissions is left out here (default: empty, every role by rank).",
  default: AUTH_DEFAULTS.rolePermissionSets,
};

function fail(message: string): never {
  throw new Error(`auth: rolePermissionSets ${message}`);
}

function setByRank(rank: number, count: number): PermissionSet {
  if (rank === 0) return PERMISSION_SET.owner;
  if (rank === count - 1) return PERMISSION_SET.member;
  return PERMISSION_SET.admin;
}

function isPermissionSet(value: string): value is PermissionSet {
  return PERMISSION_SETS.some((set) => set === value);
}

function parseEntries(
  text: string,
  roles: readonly string[],
  custom: readonly string[],
): Map<string, PermissionSet> {
  const chosen = new Map<string, PermissionSet>();
  if (text === "") return chosen;
  for (const entry of text.split(",")) {
    const [role = "", set = ""] = entry.split("=");
    if (!roles.includes(role))
      fail(`names ${role}, which is not one of roles (${roles.join(", ")}).`);
    if (chosen.has(role)) fail(`names ${role} more than once.`);
    if (custom.includes(role))
      fail(`names ${role}, which rolePermissions also names; keep it in one.`);
    if (!isPermissionSet(set))
      fail(`gives ${role} "${set}"; use one of ${PERMISSION_SETS.join(", ")}.`);
    chosen.set(role, set);
  }
  return chosen;
}

function strength(set: PermissionSet): number {
  return PERMISSION_SETS.indexOf(set);
}

// The role-rank guard lets a role manage those below it, so a role with a
// stronger set than one above it could act past its rank's intent.
function assertNonIncreasing(
  roles: readonly string[],
  sets: readonly PermissionSet[],
  custom: readonly string[],
): void {
  sets.forEach((set, rank) => {
    if (custom.includes(roles[rank] ?? "")) return;
    const above = sets.slice(0, rank);
    const weaker = above.findIndex(
      (higher, aboveRank) =>
        !custom.includes(roles[aboveRank] ?? "") &&
        strength(higher) > strength(set),
    );
    if (weaker !== -1) {
      fail(
        `gives ${roles[rank]} ${set}, stronger than ${roles[weaker]} above it (${above[weaker]}).`,
      );
    }
  });
}

/**
 * One permission set per role, in the order of `roles`. A role in `custom`
 * (auth.rolePermissions) keeps its set by rank here, unused, and is left out
 * of the rank check.
 */
export function resolvePermissionSets(
  value: unknown,
  roles: readonly string[],
  custom: readonly string[] = [],
): PermissionSet[] {
  const text = value ?? AUTH_DEFAULTS.rolePermissionSets;
  if (typeof text !== "string" || !ENTRY_LIST.test(text))
    fail(`must be ${FORMAT}, not ${String(value)}.`);
  const chosen = parseEntries(text, roles, custom);
  const sets = roles.map(
    (role, rank) => chosen.get(role) ?? setByRank(rank, roles.length),
  );
  assertNonIncreasing(roles, sets, custom);
  return sets;
}
