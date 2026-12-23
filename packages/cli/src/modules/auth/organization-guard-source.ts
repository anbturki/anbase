import {
  AUTH_ORGANIZATION_FILE,
  ORGANIZATION_GUARD_FILE,
} from "./organization-files";

/** Membership re-read on every call, through better-auth's own adapter. */
export function organizationGuardSource(): string {
  return `import { createMembershipGuard } from "@anbase/auth";
import { auth } from "./auth";
import {
  MEMBER_MODEL,
  ORGANIZATION_ROLES,
  ROLE_SEPARATOR,
} from "./${AUTH_ORGANIZATION_FILE.file}";

interface MemberRow {
  readonly role: string;
}

// A non-member gets NotFoundError (404), a member below minimumRole
// ForbiddenError (403). Call it on every request that touches an organization.
export const ${ORGANIZATION_GUARD_FILE.exported} = createMembershipGuard({
  roles: ORGANIZATION_ROLES,
  roleSeparator: ROLE_SEPARATOR,
  lookup: {
    async findRole({ organizationId, userId }) {
      const { adapter } = await auth.$context;
      const member = await adapter.findOne<MemberRow>({
        model: MEMBER_MODEL,
        where: [
          { field: "organizationId", value: organizationId },
          { field: "userId", value: userId },
        ],
      });
      return member?.role ?? null;
    },
  },
});
`;
}
