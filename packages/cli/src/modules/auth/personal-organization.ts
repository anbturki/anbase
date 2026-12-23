import type { OrganizationPlan } from "./answers";
import { ORGANIZATION_AUDIT_FILE } from "./organization-audit";
import {
  CANCELED_INVITATION_STATUS,
  ORGANIZATION_ENDPOINT,
  PENDING_INVITATION_STATUS,
} from "./organization-endpoints";
import { OWNED_FIELD } from "./schema-models";
import type { SourceEntry } from "./schema-names-source";
import { includeIf } from "./source";

/** The organization column naming the user whose personal organization it is. */
export const PERSONAL_OWNER_FIELD = OWNED_FIELD.personalOwner;

/**
 * The marker column, which only this code writes (input: false keeps it out
 * of create and update bodies, db/to-zod.mjs), and whose row goes with its
 * user (ON DELETE CASCADE); `fieldName` renames it.
 */
export function personalOwnerFieldEntry(fieldName: string | null): SourceEntry {
  const entries: SourceEntry[] = [
    ["type", '"string"'],
    ["required", "false"],
    ["input", "false"],
    ["unique", "true"],
    ["references", '{ model: USER_MODEL, field: "id", onDelete: "cascade" }'],
  ];
  if (fieldName !== null)
    entries.push(["fieldName", JSON.stringify(fieldName)]);
  return ["[PERSONAL_OWNER_FIELD]", entries];
}

/** A call refusing the hook's organization when it is someone's personal one. */
export function personalGuard(plan: OrganizationPlan, message: string): string {
  if (!plan.personalOrgOnSignUp || !plan.personalOrgProtection) return "";
  return `      refusePersonal(organization, PERSONAL_REFUSAL.${message});\n`;
}

const PROTECTION = `
function isPersonal(organization: unknown): boolean {
  const owner = field(organization, PERSONAL_OWNER_FIELD);
  return owner !== undefined && owner !== null;
}

function refusePersonal(organization: unknown, message: string): void {
  if (isPersonal(organization)) refuse("FORBIDDEN", message);
}

// /organization/leave calls no organizationHooks (routes/crud-members.mjs),
// so leaving is refused here, before the handler, and only for the owner:
// anyone else in the organization may always leave it.
const personalLeaveGuard = {
  matcher: (context: { path?: string }) => context.path === "${ORGANIZATION_ENDPOINT.leave}",
  handler: createAuthMiddleware(async (context) => {
    const organizationId = stringField(context.body, "organizationId");
    if (organizationId === null) return;
    const session = await getSessionFromCtx(context);
    if (!session) return;
    const organization = await context.context.adapter.findOne({
      model: ORGANIZATION_MODEL,
      where: [{ field: "id", value: organizationId }],
    });
    if (field(organization, PERSONAL_OWNER_FIELD) === session.user.id) {
      refuse("FORBIDDEN", PERSONAL_REFUSAL.leave);
    }
  }),
};
`;

// Anyone may create or rename an organization, so without this a user could
// take the slug a personal organization is recognised by before its owner has
// one (routes/crud-org.mjs createOrganization, updateOrganization).
const SLUG_GUARD = `
const SLUG_PATHS = {
  create: "${ORGANIZATION_ENDPOINT.create}",
  update: "${ORGANIZATION_ENDPOINT.update}",
  check: "${ORGANIZATION_ENDPOINT.checkSlug}",
} as const;

const SLUG_GUARDED: readonly string[] = Object.values(SLUG_PATHS);

function isReservedSlug(slug: string): boolean {
  return slug.toLowerCase().startsWith(PERSONAL_ORGANIZATION.slugPrefix);
}

// The owner may set their personal organization's slug back to a personal-
// slug of their own (personal-<id>, or the suffixed one a collision gave it).
async function isOwnPersonalSlug(
  context: { body: unknown; context: { adapter: PersonalAdapter } },
  slug: string,
  session: { user: { id: string }; session: unknown } | null,
): Promise<boolean> {
  if (!session) return false;
  const own = \`\${PERSONAL_ORGANIZATION.slugPrefix}\${session.user.id}\`;
  if (slug !== own && !slug.startsWith(\`\${own}-\`)) return false;
  const organizationId =
    stringField(context.body, "organizationId") ??
    stringField(session.session, "activeOrganizationId");
  if (organizationId === null) return false;
  const organization = await context.context.adapter.findOne({
    model: ORGANIZATION_MODEL,
    where: [{ field: "id", value: organizationId }],
  });
  return field(organization, PERSONAL_OWNER_FIELD) === session.user.id;
}

// check-slug answers "taken" for a reserved slug, as create would refuse it.
const personalSlugGuard = {
  matcher: (context: { path?: string }) =>
    context.path !== undefined && SLUG_GUARDED.includes(context.path),
  handler: createAuthMiddleware(async (context) => {
    const data = context.path === SLUG_PATHS.update ? field(context.body, "data") : context.body;
    const slug = stringField(data, "slug");
    if (slug === null || !isReservedSlug(slug)) return;
    if (context.path === SLUG_PATHS.update) {
      const session = await getSessionFromCtx(context);
      if (await isOwnPersonalSlug(context, slug, session)) return;
    }
    refuse("BAD_REQUEST", PERSONAL_REFUSAL.reservedSlug);
  }),
};
`;

// With protection on, a personal organization cannot have other members, so
// an adopted one's open invitations are cancelled with the adoption; without
// it they stay, as on any organization.
const ADOPTED_INVITATION = `
const ADOPTED_INVITATION = {
  pending: "${PENDING_INVITATION_STATUS}",
  canceled: "${CANCELED_INVITATION_STATUS}",
} as const;
`;

const CANCEL_INVITATIONS = `    await tx.updateMany({
      model: INVITATION_MODEL,
      where: [
        { field: "organizationId", value: unmarked.id },
        { field: "status", value: ADOPTED_INVITATION.pending },
      ],
      update: { status: ADOPTED_INVITATION.canceled },
    });
`;

/**
 * Every new user gets an organization of their own, marked by
 * PERSONAL_OWNER_FIELD; a sign-in repairs one that is missing.
 */
export function personalOrganizationSource(plan: OrganizationPlan): string {
  if (!plan.personalOrgOnSignUp) return "";
  const protection = plan.personalOrgProtection;
  const guards = protection
    ? "personalSlugGuard, personalLeaveGuard"
    : "personalSlugGuard";
  return `
// Written straight to the tables, so organizationHooks (beforeAddMember,
// afterCreateOrganization) do not run for it.
const PERSONAL_ORGANIZATION = {
  slugPrefix: "personal-",
  // OTP and magic-link sign-ups have no name: fall back to the email's local part.
  name: (user: User) => withinNameLimit(user.name || (user.email.split("@")[0] ?? user.email)),
} as const;

// Cut at a code point, so a long name never ends in half a character.
function withinNameLimit(name: string): string {
  let kept = "";
  for (const character of name) {
    if (kept.length + character.length > ORGANIZATION_NAME_MAX) break;
    kept += character;
  }
  return kept;
}

const PERSONAL_REFUSAL = {
  invite: "A personal organization cannot have other members.",
  delete: "A personal organization is deleted with its user.",
  leave: "You cannot leave your personal organization.",
  reservedSlug: \`Organization slugs starting with "\${PERSONAL_ORGANIZATION.slugPrefix}" are reserved.\`,
} as const;

interface OrganizationRow {
  readonly id: string;
}

type PersonalAdapter = AuthContext["adapter"];
// The adapter, or the one a transaction hands its callback.
type PersonalReader = Pick<PersonalAdapter, "findOne" | "findMany">;

${includeIf(protection, ADOPTED_INVITATION)}
function personalOf(adapter: PersonalAdapter, userId: string): Promise<OrganizationRow | null> {
  return adapter.findOne<OrganizationRow>({
    model: ORGANIZATION_MODEL,
    where: [{ field: PERSONAL_OWNER_FIELD, value: userId }],
  });
}

// A personal organization made before the marker existed: its generated slug,
// the user its only member, in the creator role. Anything shared is not one.
async function unmarkedPersonalOf(adapter: PersonalReader, userId: string): Promise<OrganizationRow | null> {
  const organization = await adapter.findOne<
    OrganizationRow & Partial<Record<typeof PERSONAL_OWNER_FIELD, string | null>>
  >({
    model: ORGANIZATION_MODEL,
    where: [{ field: "slug", value: \`\${PERSONAL_ORGANIZATION.slugPrefix}\${userId}\` }],
  });
  // An adapter without the column (memory, MongoDB) returns no field at all.
  if (organization === null || (organization[PERSONAL_OWNER_FIELD] ?? null) !== null) return null;
  const members = await adapter.findMany<{ userId: string; role: string }>({
    model: MEMBER_MODEL,
    where: [{ field: "organizationId", value: organization.id }],
  });
  const [only] = members;
  const soleOwner =
    members.length === 1 && only?.userId === userId && rolesIn(only.role).includes(CREATOR_ROLE);
  return soleOwner ? organization : null;
}

const SLUG_SUFFIX_BYTES = 4;

function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SLUG_SUFFIX_BYTES));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// personal-<id> is someone else's organization when it was not adopted: the
// marker, not the slug, makes an organization personal, so a suffix is enough.
async function freePersonalSlug(adapter: PersonalAdapter, userId: string): Promise<string> {
  const slug = \`\${PERSONAL_ORGANIZATION.slugPrefix}\${userId}\`;
  const taken = await adapter.findOne({
    model: ORGANIZATION_MODEL,
    where: [{ field: "slug", value: slug }],
  });
  return taken === null ? slug : \`\${slug}-\${randomSuffix()}\`;
}

async function createPersonal(adapter: PersonalAdapter, user: User): Promise<string> {
  const slug = await freePersonalSlug(adapter, user.id);
  return adapter.transaction(async (tx) => {
    const now = new Date();
    const created = await tx.create<
      { name: string; slug: string; createdAt: Date; [PERSONAL_OWNER_FIELD]: string },
      OrganizationRow
    >({
      model: ORGANIZATION_MODEL,
      data: {
        name: PERSONAL_ORGANIZATION.name(user),
        slug,
        createdAt: now,
        [PERSONAL_OWNER_FIELD]: user.id,
      },
    });
    await tx.create({
      model: MEMBER_MODEL,
      data: { organizationId: created.id, userId: user.id, role: CREATOR_ROLE, createdAt: now },
    });
    return created.id;
  });
}

// The check and the writes run in one transaction, so a failure leaves the
// organization unmarked with its invitations open, never half adopted. A
// member a concurrent request commits in between is not seen: the database
// default (READ COMMITTED on Postgres) takes no lock on the rows read.
async function adoptUnmarkedPersonal(adapter: PersonalAdapter, userId: string): Promise<boolean> {
  return adapter.transaction(async (tx) => {
    const unmarked = await unmarkedPersonalOf(tx, userId);
    if (unmarked === null) return false;
    await tx.update({
      model: ORGANIZATION_MODEL,
      where: [{ field: "id", value: unmarked.id }],
      update: { [PERSONAL_OWNER_FIELD]: userId },
    });
${includeIf(protection, CANCEL_INVITATIONS)}    return true;
  });
}

/**
 * Idempotent: finds, marks or creates the user's personal organization, and
 * records one it creates once the transaction commits.
 */
export async function ensurePersonalOrganization(
  adapter: PersonalAdapter,
  user: User,
  headers?: Headers,
): Promise<void> {
  if ((await personalOf(adapter, user.id)) !== null) return;
  if (await adoptUnmarkedPersonal(adapter, user.id)) return;
  const organizationId = await createPersonal(adapter, user);
  await ${ORGANIZATION_AUDIT_FILE.personal}({ organizationId, userId: user.id, headers });
}
${includeIf(protection, PROTECTION)}${SLUG_GUARD}
const personalLogger = createLogger({ name: "personal-organization", level: config.log.level });

const personalOrganization = {
  id: "personal-organization",
  init: (context) => ({
    options: {
      databaseHooks: {
        user: {
          create: {
            // A failure is logged, not thrown: the user is already committed,
            // and the next sign-in repairs it.
            after: async (user, endpoint) => {
              try {
                await ensurePersonalOrganization(context.adapter, user, endpoint?.headers);
              } catch (error) {
                personalLogger.error(
                  { err: error, userId: user.id },
                  "personal organization creation failed",
                );
              }
            },
          },
          // The marker's foreign key does this in the database; this covers
          // adapters without one.
          delete: {
            before: async (user) => {
              await context.adapter.deleteMany({
                model: ORGANIZATION_MODEL,
                where: [{ field: PERSONAL_OWNER_FIELD, value: user.id }],
              });
            },
          },
        },
        // A sign-up whose after hook failed has no personal organization; the
        // next sign-in makes it.
        session: {
          create: {
            // A failed repair must not lock the user out: it is logged and
            // retried on the next sign-in.
            before: async (session, endpoint) => {
              // Inside better-auth's own transaction (email sign-up writes the
              // user and its first session in one), a failed query would abort
              // it and fail the sign-up; user.create.after runs once it commits.
              if ((await getCurrentAdapter(context.adapter)) !== context.adapter) return;
              try {
                const user = await context.internalAdapter.findUserById(session.userId);
                if (user !== null) {
                  await ensurePersonalOrganization(context.adapter, user, endpoint?.headers);
                }
              } catch (error) {
                personalLogger.error(
                  { err: error, userId: session.userId },
                  "personal organization repair failed",
                );
              }
            },
          },
        },
      },
    },
  }),
  hooks: {
    before: [${guards}],
  },
} satisfies BetterAuthPlugin;
`;
}
