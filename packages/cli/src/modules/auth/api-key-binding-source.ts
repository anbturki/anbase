import type { ApiKeyPlan } from "./answers";
import { ORGANIZATION_ENDPOINT } from "./organization-endpoints";
import { fieldNameOf, modelNameOf } from "./schema-lookup";
import {
  AUTH_MODEL,
  OWNED_FIELD,
  type PLUGIN_OWNED_FIELDS,
} from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { renderEntries, type SourceEntry } from "./schema-names-source";
import { includeIf } from "./source";

type BindingField = (typeof PLUGIN_OWNED_FIELDS.apikey)[number];

const BINDING_TARGET = {
  [OWNED_FIELD.keyUser]: AUTH_MODEL.user,
  [OWNED_FIELD.keyOrganization]: AUTH_MODEL.organization,
} as const satisfies Record<BindingField, string>;

function bindingField(field: BindingField, names: SchemaNames): SourceEntry {
  const entries: SourceEntry[] = [
    ["type", '"string"'],
    ["required", "false"],
    ["input", "false"],
    [
      "references",
      `{ model: "${BINDING_TARGET[field]}", field: "id", onDelete: "cascade" }`,
    ],
  ];
  const renamed = fieldNameOf(names, AUTH_MODEL.apikey, field);
  if (renamed !== field) entries.push(["fieldName", JSON.stringify(renamed)]);
  return [field, entries];
}

// Each id column references its row with ON DELETE CASCADE, so deleting the
// user or the organization deletes the keys acting for it. Plugins' schemas
// merge per model and the last one's modelName wins (@better-auth/core
// db/get-tables.mjs), so a renamed apikey model is named here too.
function bindingSchema(plan: ApiKeyPlan, names: SchemaNames): string {
  const fields = [bindingField(OWNED_FIELD.keyUser, names)];
  if (plan.orgScoped) {
    fields.push(bindingField(OWNED_FIELD.keyOrganization, names));
  }
  const modelName = modelNameOf(names, AUTH_MODEL.apikey);
  const entries: SourceEntry[] = [["fields", fields]];
  if (modelName !== AUTH_MODEL.apikey) {
    entries.unshift(["modelName", JSON.stringify(modelName)]);
  }
  return renderEntries([["[API_KEY_TABLE_NAME]", entries]], 2);
}

// A member's keys in an organization go with their membership, so a later
// switch of ORGANIZATION_KEY_OWNER cannot bring a departed member's key back.
// remove-member answers { member }, leave the member row (routes/crud-members.mjs).
const MEMBER_REMOVAL = `
const MEMBER_REMOVAL_PATHS = {
  remove: "${ORGANIZATION_ENDPOINT.removeMember}",
  leave: "${ORGANIZATION_ENDPOINT.leave}",
} as const;

interface RemovedMember {
  readonly userId: string;
  readonly organizationId: string;
}

function removedMemberOf(returned: unknown): RemovedMember | null {
  const row =
    typeof returned === "object" && returned !== null && "member" in returned
      ? returned.member
      : returned;
  if (typeof row !== "object" || row === null) return null;
  if (!("userId" in row) || typeof row.userId !== "string") return null;
  if (!("organizationId" in row) || typeof row.organizationId !== "string") return null;
  return { userId: row.userId, organizationId: row.organizationId };
}

const memberKeyRemoval = {
  matcher: (context: { path?: string }) =>
    context.path === MEMBER_REMOVAL_PATHS.remove || context.path === MEMBER_REMOVAL_PATHS.leave,
  handler: createAuthMiddleware(async (context) => {
    const removed = removedMemberOf(context.context.returned);
    if (removed === null) return;
    await context.context.adapter.deleteMany({
      model: API_KEY_TABLE_NAME,
      where: [
        { field: "organizationId", value: removed.organizationId },
        { field: "userId", value: removed.userId },
      ],
    });
  }),
};
`;

/**
 * Generated into auth-api-keys.ts: records, beside better-auth's single
 * referenceId, the user and organization a key acts for.
 */
export function apiKeyBindingSource(
  plan: ApiKeyPlan,
  names: SchemaNames,
): string {
  const removal = includeIf(plan.orgScoped, "\n      memberKeyRemoval,");
  return `${includeIf(plan.orgScoped, MEMBER_REMOVAL)}
// What an organization key acts for: API_KEY_OWNER_KIND.organization (the
// organization, whoever made it) or API_KEY_OWNER_KIND.member (the user who
// made it, only while they belong to the organization).
export const ORGANIZATION_KEY_OWNER: ApiKeyOwnerKind = API_KEY_OWNER_KIND.${plan.orgBinding};

interface CreatedKey {
  readonly id: string;
  readonly configId: string;
  readonly referenceId: string;
}

function isCreatedKey(value: unknown): value is CreatedKey {
  if (typeof value !== "object" || value === null) return false;
  return (
    "id" in value &&
    typeof value.id === "string" &&
    "configId" in value &&
    typeof value.configId === "string" &&
    "referenceId" in value &&
    typeof value.referenceId === "string"
  );
}

interface KeyBinding {
  readonly userId: string | null;
  readonly organizationId?: string;
}

// createApiKey takes the maker from the session, or server-side from body.userId.
function makerOf(body: unknown, sessionUserId: string | undefined): string | null {
  if (sessionUserId !== undefined) return sessionUserId;
  if (typeof body !== "object" || body === null || !("userId" in body)) return null;
  return typeof body.userId === "string" ? body.userId : null;
}

function bindingOf(key: CreatedKey, maker: string | null): KeyBinding {
  if (key.configId !== API_KEY_CONFIG.organization) {
    return { userId: key.referenceId };
  }
  const actsForMaker = ORGANIZATION_KEY_OWNER === API_KEY_OWNER_KIND.member;
  return {
    userId: actsForMaker ? maker : null,
    organizationId: key.referenceId,
  };
}

const apiKeyBinding = {
  id: "api-key-binding",
  schema: {
${bindingSchema(plan, names)}  },
  hooks: {
    after: [
      {
        matcher: (context) => context.path === CREATE_PATH,
        handler: createAuthMiddleware(async (context) => {
          const created = context.context.returned;
          if (!isCreatedKey(created)) return;
          const session = await getSessionFromCtx(context);
          const maker = makerOf(context.body, session?.user.id);
          await context.context.adapter.update({
            model: API_KEY_TABLE_NAME,
            where: [{ field: "id", value: created.id }],
            update: bindingOf(created, maker),
          });
        }),
      },${removal}
    ],
  },
} satisfies BetterAuthPlugin;
`;
}
