import type { ApiKeyPlan } from "./answers";
import { AUTH_API_KEYS_FILE } from "./api-keys";
import { AUTH_MODEL } from "./schema-models";

export const API_KEY_VERIFIER_FILE = {
  file: "api-key-verifier",
  exported: "createApiKeyVerifierAdapter",
} as const;

const MILLISECONDS_PER_SECOND = 1000;

// better-auth's model keys, which its adapter maps to the configured names.
const OWNER_LOOKUP = `
const OWNER_MODEL = {
  user: "${AUTH_MODEL.user}",
  organization: "${AUTH_MODEL.organization}",
  member: "${AUTH_MODEL.member}",
} as const;

interface OwnerQuery {
  readonly model: string;
  readonly where: { field: string; value: string }[];
}

function ownerQuery(owner: ApiKeyOwner): OwnerQuery {
  switch (owner.kind) {
    case API_KEY_OWNER_KIND.user:
      return { model: OWNER_MODEL.user, where: [{ field: "id", value: owner.userId }] };
    case API_KEY_OWNER_KIND.organization:
      return {
        model: OWNER_MODEL.organization,
        where: [{ field: "id", value: owner.organizationId }],
      };
    case API_KEY_OWNER_KIND.member:
      return {
        model: OWNER_MODEL.member,
        where: [
          { field: "organizationId", value: owner.organizationId },
          { field: "userId", value: owner.userId },
        ],
      };
  }
}
`;

/**
 * The ApiKeyVerifierPort adapter: reads the key through better-auth's own
 * adapter, refuses a key whose owner is gone, and writes its last use at most
 * once per throttle window, where better-auth's verifyApiKey writes on every
 * call.
 */
export function apiKeyVerifierSource(plan: ApiKeyPlan): string {
  const throttleMs = plan.lastUsedThrottleSeconds * MILLISECONDS_PER_SECOND;
  return `import {
  API_KEY_OWNER_KIND,
  type ApiKeyOwner,
  type ApiKeyVerifierPort,
  createApiKeyVerifier,
  type StoredApiKey,
} from "@anbase/auth";
import type { Logger } from "@anbase/logger";
import { API_KEY_TABLE_NAME, defaultKeyHasher } from "@better-auth/api-key";
import { auth } from "./auth";
import {
  API_KEY_CONFIG,
  API_KEY_FORMAT,
  API_KEY_SCOPE_STATEMENT,
  ORGANIZATION_KEY_OWNER,
} from "./${AUTH_API_KEYS_FILE.file}";

const LAST_USED_THROTTLE_MS = ${throttleMs};

interface ApiKeyRow {
  readonly id: string;
  readonly configId: string | null;
  readonly referenceId: string;
  readonly userId: string | null;
  readonly enabled: boolean | null;
  readonly expiresAt: Date | null;
  readonly lastRequest: Date | null;
  readonly permissions: string | null;
}

// null for a member-bound key with no recorded maker: the verifier refuses it.
function ownerOf(row: ApiKeyRow): ApiKeyOwner | null {
  if (row.configId !== API_KEY_CONFIG.organization) {
    return { kind: API_KEY_OWNER_KIND.user, userId: row.referenceId };
  }
  if (ORGANIZATION_KEY_OWNER !== API_KEY_OWNER_KIND.member) {
    return { kind: API_KEY_OWNER_KIND.organization, organizationId: row.referenceId };
  }
  if (row.userId === null) return null;
  return {
    kind: API_KEY_OWNER_KIND.member,
    userId: row.userId,
    organizationId: row.referenceId,
  };
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function scopesOf(permissions: string | null): string[] {
  if (permissions === null) return [];
  const statements = parsed(permissions);
  if (typeof statements !== "object" || statements === null) return [];
  if (!(API_KEY_SCOPE_STATEMENT in statements)) return [];
  const scopes: unknown = statements[API_KEY_SCOPE_STATEMENT];
  if (!Array.isArray(scopes)) return [];
  return scopes.filter((scope): scope is string => typeof scope === "string");
}

function stored(row: ApiKeyRow): StoredApiKey {
  return {
    id: row.id,
    owner: ownerOf(row),
    scopes: scopesOf(row.permissions),
    enabled: row.enabled !== false,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastRequest,
  };
}
${OWNER_LOOKUP}
// Build it once at the composition root with the app's logger, then verify a
// request with bearerToken(request) from @anbase/auth and
// verifier.verify(token, { scopes }).
export function ${API_KEY_VERIFIER_FILE.exported}(
  logger: Logger,
): ApiKeyVerifierPort {
  return createApiKeyVerifier({
    format: API_KEY_FORMAT,
    hash: defaultKeyHasher,
    lastUsedThrottleMs: LAST_USED_THROTTLE_MS,
    store: {
      async findByHash(hash) {
        const { adapter } = await auth.$context;
        const row = await adapter.findOne<ApiKeyRow>({
          model: API_KEY_TABLE_NAME,
          where: [{ field: "key", value: hash }],
        });
        return row === null ? null : stored(row);
      },
      async ownerExists(owner) {
        const { adapter } = await auth.$context;
        const found = await adapter.findOne<{ id: string }>(ownerQuery(owner));
        return found !== null;
      },
      async touch(id, at) {
        const { adapter } = await auth.$context;
        await adapter.update({
          model: API_KEY_TABLE_NAME,
          where: [{ field: "id", value: id }],
          update: { lastRequest: at },
        });
      },
    },
    onTouchError: (error) =>
      logger.warn({ err: error }, "api key last-used write failed"),
  });
}
`;
}
