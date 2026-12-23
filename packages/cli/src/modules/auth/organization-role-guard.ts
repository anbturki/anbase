import {
  ORGANIZATION_ENDPOINT,
  PENDING_INVITATION_STATUS,
} from "./organization-endpoints";

// better-auth guards only its creatorRole (routes crud-members.mjs
// updateMemberRole and removeMember, crud-invites.mjs createInvitation and
// cancelInvitation), so without this a middle role could promote itself,
// invite above itself, or remove a member or cancel an invitation above it.
// Its organizationHooks get the resolved member but not who is acting, so
// the check runs here, reading each route's target from the one body field
// that route's handler reads.
export const ROLE_RANK_GUARD = `
const ROLE_CHANGE_PATHS = {
  invite: "${ORGANIZATION_ENDPOINT.inviteMember}",
  update: "${ORGANIZATION_ENDPOINT.updateMemberRole}",
  remove: "${ORGANIZATION_ENDPOINT.removeMember}",
  cancel: "${ORGANIZATION_ENDPOINT.cancelInvitation}",
} as const;

type RoleChangePath = (typeof ROLE_CHANGE_PATHS)[keyof typeof ROLE_CHANGE_PATHS];

const GUARDED_PATHS: readonly string[] = Object.values(ROLE_CHANGE_PATHS);

const EMAIL_MARKER = "@";
const PENDING_INVITATION = "${PENDING_INVITATION_STATUS}";

const ABOVE_OWN_ROLE = "You can't give a role above your own.";
const ABOVE_OWN_MEMBER = "You can't change a member ranked above you.";
const ABOVE_OWN_INVITATION = "You can't cancel an invitation to a role above your own.";

interface MemberRow {
  readonly id: string;
  readonly role: string;
}

interface UserRow {
  readonly id: string;
}

interface InvitationRow {
  readonly organizationId: string;
  readonly role: string | null;
}

type Adapter = AuthContext["adapter"];

interface RankCheck {
  readonly adapter: Adapter;
  readonly organizationId: string;
  readonly actorRank: number;
  readonly body: unknown;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function stringField(value: unknown, key: string): string | null {
  const found = field(value, key);
  return typeof found === "string" && found !== "" ? found : null;
}

function requestedRoles(role: unknown): string[] {
  if (typeof role === "string") return rolesIn(role);
  if (!Array.isArray(role)) return [];
  return role.flatMap((item) => (typeof item === "string" ? rolesIn(item) : []));
}

// The highest rank among the roles; one past the lowest when none is known.
function highestRank(roles: readonly string[]): number {
  const ranks = roles.map(rankOf).filter((rank) => rank !== -1);
  return ranks.length ? Math.min(...ranks) : ORGANIZATION_ROLES.length;
}

function outranks(stored: string | null, actorRank: number): boolean {
  return stored !== null && highestRank(rolesIn(stored)) < actorRank;
}

function memberOf(
  adapter: Adapter,
  organizationId: string,
  userId: string,
): Promise<MemberRow | null> {
  return adapter.findOne<MemberRow>({
    model: MEMBER_MODEL,
    where: [
      { field: "organizationId", value: organizationId },
      { field: "userId", value: userId },
    ],
  });
}

function memberById(adapter: Adapter, id: string): Promise<MemberRow | null> {
  return adapter.findOne<MemberRow>({
    model: MEMBER_MODEL,
    where: [{ field: "id", value: id }],
  });
}

function invitationById(adapter: Adapter, id: string): Promise<InvitationRow | null> {
  return adapter.findOne<InvitationRow>({
    model: INVITATION_MODEL,
    where: [{ field: "id", value: id }],
  });
}

// removeMember reads memberIdOrEmail: an email names a member of the
// organization, anything else a member id.
async function memberByIdOrEmail(
  adapter: Adapter,
  organizationId: string,
  idOrEmail: string,
): Promise<MemberRow | null> {
  if (!idOrEmail.includes(EMAIL_MARKER)) return memberById(adapter, idOrEmail);
  const user = await adapter.findOne<UserRow>({
    model: USER_MODEL,
    where: [{ field: "email", value: idOrEmail.toLowerCase() }],
  });
  return user ? memberOf(adapter, organizationId, user.id) : null;
}

// With resend, createInvitation renews the pending invitation it finds and
// ignores the body's role, so that stored role is the one to rank.
async function checkInvite(check: RankCheck): Promise<void> {
  const email = stringField(check.body, "email");
  if (!field(check.body, "resend") || email === null) return;
  const pending = await check.adapter.findMany<InvitationRow>({
    model: INVITATION_MODEL,
    where: [
      { field: "email", value: email.toLowerCase() },
      { field: "organizationId", value: check.organizationId },
      { field: "status", value: PENDING_INVITATION },
    ],
  });
  if (pending.some((invitation) => outranks(invitation.role, check.actorRank))) {
    refuse("FORBIDDEN", ABOVE_OWN_ROLE);
  }
}

async function checkUpdate(check: RankCheck): Promise<void> {
  const memberId = stringField(check.body, "memberId");
  const target = memberId === null ? null : await memberById(check.adapter, memberId);
  if (outranks(target?.role ?? null, check.actorRank)) refuse("FORBIDDEN", ABOVE_OWN_MEMBER);
}

async function checkRemove(check: RankCheck): Promise<void> {
  const idOrEmail = stringField(check.body, "memberIdOrEmail");
  const target =
    idOrEmail === null
      ? null
      : await memberByIdOrEmail(check.adapter, check.organizationId, idOrEmail);
  if (outranks(target?.role ?? null, check.actorRank)) refuse("FORBIDDEN", ABOVE_OWN_MEMBER);
}

async function checkCancel(check: RankCheck): Promise<void> {
  const invitationId = stringField(check.body, "invitationId");
  const invitation =
    invitationId === null ? null : await invitationById(check.adapter, invitationId);
  if (outranks(invitation?.role ?? null, check.actorRank)) {
    refuse("FORBIDDEN", ABOVE_OWN_INVITATION);
  }
}

const TARGET_CHECKS = {
  [ROLE_CHANGE_PATHS.invite]: checkInvite,
  [ROLE_CHANGE_PATHS.update]: checkUpdate,
  [ROLE_CHANGE_PATHS.remove]: checkRemove,
  [ROLE_CHANGE_PATHS.cancel]: checkCancel,
} as const satisfies Record<RoleChangePath, (check: RankCheck) => Promise<void>>;

function isGuardedPath(path: string | undefined): path is RoleChangePath {
  return path !== undefined && GUARDED_PATHS.includes(path);
}

// Resolved exactly as each handler resolves it: cancelInvitation from the
// invitation, the others from the body or, when that is missing or empty
// (\`||\`), the session's active organization.
async function organizationOf(
  adapter: Adapter,
  path: RoleChangePath,
  body: unknown,
  session: unknown,
): Promise<string | null> {
  if (path === ROLE_CHANGE_PATHS.cancel) {
    const invitationId = stringField(body, "invitationId");
    if (invitationId === null) return null;
    return (await invitationById(adapter, invitationId))?.organizationId ?? null;
  }
  return stringField(body, "organizationId") ?? stringField(session, "activeOrganizationId");
}

const roleRankGuard = {
  id: "organization-role-rank",
  hooks: {
    before: [
      {
        matcher: (context) => isGuardedPath(context.path),
        handler: createAuthMiddleware(async (context) => {
          const { path } = context;
          if (!isGuardedPath(path)) return;
          const session = await getSessionFromCtx(context);
          // No session: better-auth's session middleware refuses the call.
          if (!session) return;
          const { adapter } = context.context;
          const organizationId = await organizationOf(
            adapter,
            path,
            context.body,
            session.session,
          );
          // Never let a call through unchecked.
          if (organizationId === null) {
            refuse("FORBIDDEN", "No organization to check your role in.");
          }
          const actor = await memberOf(adapter, organizationId, session.user.id);
          if (!actor) refuse("FORBIDDEN", "You are not a member of this organization.");
          const actorRank = highestRank(rolesIn(actor.role));
          const roles = requestedRoles(field(context.body, "role"));
          assertKnownRoles(roles);
          if (roles.some((role) => rankOf(role) < actorRank)) {
            refuse("FORBIDDEN", ABOVE_OWN_ROLE);
          }
          await TARGET_CHECKS[path]({
            adapter,
            organizationId,
            actorRank,
            body: context.body,
          });
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
`;
