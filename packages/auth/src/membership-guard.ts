import { ForbiddenError, NotFoundError } from "@anbase/errors";

export interface MembershipQuery {
  readonly organizationId: string;
  readonly userId: string;
}

/** Reads a member's stored role; null when the user is not a member. Read on every call, never cached. */
export interface MembershipLookupPort {
  findRole(query: MembershipQuery): Promise<string | null>;
}

export interface Membership<Role extends string> extends MembershipQuery {
  /** The member's highest role, when several are stored. */
  readonly role: Role;
}

export interface MembershipRequirement<Role extends string>
  extends MembershipQuery {
  /** The lowest role allowed; unset admits any member with a known role. */
  readonly minimumRole?: Role;
}

export interface MembershipGuard<Role extends string> {
  readonly roles: readonly Role[];
  /**
   * The membership, or throws `errors.notFound` (default `NotFoundError`)
   * for a non-member, so the organization's existence is not revealed, and
   * `errors.forbidden` (default `ForbiddenError`) for a member below
   * `minimumRole` or with no known role.
   */
  require(requirement: MembershipRequirement<Role>): Promise<Membership<Role>>;
}

export interface MembershipErrors {
  /** Thrown for a non-member. */
  readonly notFound: () => Error;
  /** Thrown for a member below the required role. */
  readonly forbidden: () => Error;
}

export const DEFAULT_MEMBERSHIP_GUARD = {
  /** better-auth's organization plugin stores several roles comma-joined. */
  roleSeparator: ",",
  errors: {
    notFound: () => new NotFoundError(),
    forbidden: () => new ForbiddenError(),
  },
} as const satisfies { roleSeparator: string; errors: MembershipErrors };

export interface MembershipGuardConfig<Role extends string> {
  /** Every role, highest first: a role's rank is its position. */
  readonly roles: readonly Role[];
  readonly lookup: MembershipLookupPort;
  readonly roleSeparator?: string;
  /** Replace either error; unset keeps NotFoundError and ForbiddenError. */
  readonly errors?: Partial<MembershipErrors>;
}

function checkedRoles<Role extends string>(
  roles: readonly Role[],
): readonly Role[] {
  if (!roles.length) {
    throw new Error(
      "createMembershipGuard: roles must name at least one role.",
    );
  }
  const repeated = roles.filter((role, index) => roles.indexOf(role) !== index);
  if (repeated.length) {
    throw new Error(
      `createMembershipGuard: roles repeat ${[...new Set(repeated)].join(", ")}.`,
    );
  }
  return roles;
}

export function createMembershipGuard<const Role extends string>(
  config: MembershipGuardConfig<Role>,
): MembershipGuard<Role> {
  const roles = checkedRoles(config.roles);
  const separator =
    config.roleSeparator ?? DEFAULT_MEMBERSHIP_GUARD.roleSeparator;
  const errors: MembershipErrors = {
    ...DEFAULT_MEMBERSHIP_GUARD.errors,
    ...config.errors,
  };

  const ranked: readonly string[] = roles;

  function rankOf(role: string): number {
    return ranked.indexOf(role);
  }

  function highestRole(stored: string): Role | undefined {
    const ranks = stored
      .split(separator)
      .map((role) => rankOf(role.trim()))
      .filter((rank) => rank !== -1);
    if (!ranks.length) return undefined;
    return roles[Math.min(...ranks)];
  }

  function requiredRank(minimumRole: Role | undefined): number {
    if (minimumRole === undefined) return roles.length - 1;
    const rank = rankOf(minimumRole);
    if (rank === -1) {
      throw new Error(
        `createMembershipGuard: minimumRole "${minimumRole}" is not one of ${roles.join(", ")}.`,
      );
    }
    return rank;
  }

  return {
    roles,
    async require({ organizationId, userId, minimumRole }) {
      const required = requiredRank(minimumRole);
      const stored = await config.lookup.findRole({ organizationId, userId });
      if (stored === null) throw errors.notFound();
      const role = highestRole(stored);
      if (role === undefined || rankOf(role) > required) {
        throw errors.forbidden();
      }
      return { organizationId, userId, role };
    },
  };
}
