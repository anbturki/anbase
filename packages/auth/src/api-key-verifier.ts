import type { ApiKeyFormat } from "./api-key-format";

export const API_KEY_VERIFY_CODES = [
  "malformed",
  "unknown",
  "disabled",
  "no_expiry",
  "expired",
  "owner_gone",
  "insufficient_scope",
] as const;
export type ApiKeyVerifyCode = (typeof API_KEY_VERIFY_CODES)[number];
export const API_KEY_VERIFY_CODE = {
  malformed: "malformed",
  unknown: "unknown",
  disabled: "disabled",
  no_expiry: "no_expiry",
  expired: "expired",
  owner_gone: "owner_gone",
  insufficient_scope: "insufficient_scope",
} as const satisfies Record<ApiKeyVerifyCode, ApiKeyVerifyCode>;

export const API_KEY_OWNER_KINDS = ["user", "organization", "member"] as const;
export type ApiKeyOwnerKind = (typeof API_KEY_OWNER_KINDS)[number];
export const API_KEY_OWNER_KIND = {
  user: "user",
  organization: "organization",
  member: "member",
} as const satisfies Record<ApiKeyOwnerKind, ApiKeyOwnerKind>;

/**
 * Who a key acts for: a user, an organization (no single user), or a user
 * within one organization, which the key stops serving once they leave it.
 */
export type ApiKeyOwner =
  | { readonly kind: typeof API_KEY_OWNER_KIND.user; readonly userId: string }
  | {
      readonly kind: typeof API_KEY_OWNER_KIND.organization;
      readonly organizationId: string;
    }
  | {
      readonly kind: typeof API_KEY_OWNER_KIND.member;
      readonly userId: string;
      readonly organizationId: string;
    };

export interface ApiKeyPrincipal {
  readonly keyId: string;
  readonly owner: ApiKeyOwner;
  readonly scopes: readonly string[];
  readonly expiresAt: Date;
}

export type ApiKeyVerifyResult =
  | { readonly ok: true; readonly principal: ApiKeyPrincipal }
  | { readonly ok: false; readonly code: ApiKeyVerifyCode };

export interface ApiKeyVerifyOptions {
  /** Every one of these must be among the key's scopes. */
  readonly scopes?: readonly string[];
}

export interface ApiKeyVerifierPort {
  verify(
    token: string,
    options?: ApiKeyVerifyOptions,
  ): Promise<ApiKeyVerifyResult>;
}

/** A key as its store holds it, found by the hash of the token. */
export interface StoredApiKey {
  readonly id: string;
  /** null when the store can no longer name the owner: the key is refused. */
  readonly owner: ApiKeyOwner | null;
  readonly scopes: readonly string[];
  readonly enabled: boolean;
  readonly expiresAt: Date | null;
  readonly lastUsedAt: Date | null;
}

export interface ApiKeyStorePort {
  findByHash(hash: string): Promise<StoredApiKey | null>;
  /**
   * Whether the owner still exists: the user, the organization, or the
   * user's membership of the organization. Checked on every verification,
   * so a key of a deleted user or a departed member stops working at once.
   */
  ownerExists(owner: ApiKeyOwner): Promise<boolean>;
  /** Records that the key was used at `at`. */
  touch(id: string, at: Date): Promise<void>;
}

export type ApiKeyHash = (token: string) => Promise<string>;

export const DEFAULT_API_KEY_VERIFIER = {
  lastUsedThrottleMs: 5 * 60 * 1000,
} as const;

export interface ApiKeyVerifierConfig {
  readonly format: Pick<ApiKeyFormat, "isWellFormed">;
  readonly store: ApiKeyStorePort;
  /** Defaults to `hashApiKey`. */
  readonly hash?: ApiKeyHash;
  /** A key's last use is written at most once per this window; 0 writes every use. */
  readonly lastUsedThrottleMs?: number;
  readonly now?: () => Date;
  /** Called when the last-used write fails; the default rethrows, failing the verification. */
  readonly onTouchError?: (error: unknown) => void;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** SHA-256, base64url without padding: the hash better-auth's api-key plugin stores. */
export async function hashApiKey(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return base64Url(new Uint8Array(digest));
}

function rethrow(error: unknown): never {
  throw error;
}

function failure(code: ApiKeyVerifyCode): ApiKeyVerifyResult {
  return { ok: false, code };
}

function missingScope(
  granted: readonly string[],
  required: readonly string[],
): boolean {
  return required.some((scope) => !granted.includes(scope));
}

function isTouchDue(
  lastUsedAt: Date | null,
  now: Date,
  throttleMs: number,
): boolean {
  if (lastUsedAt === null) return true;
  return now.getTime() - lastUsedAt.getTime() >= throttleMs;
}

function checkedThrottle(throttleMs: number): number {
  if (!Number.isFinite(throttleMs) || throttleMs < 0) {
    throw new Error(
      `API key lastUsedThrottleMs must be 0 or more milliseconds, not ${throttleMs}.`,
    );
  }
  return throttleMs;
}

/**
 * Verifies a token against its store: the format's checksum first, so a
 * malformed token never reaches the store, then enabled, expiry and scopes.
 * Every key must expire: one stored without an expiry is refused.
 */
export function createApiKeyVerifier(
  config: ApiKeyVerifierConfig,
): ApiKeyVerifierPort {
  const hash = config.hash ?? hashApiKey;
  const now = config.now ?? (() => new Date());
  const onTouchError = config.onTouchError ?? rethrow;
  const throttleMs = checkedThrottle(
    config.lastUsedThrottleMs ?? DEFAULT_API_KEY_VERIFIER.lastUsedThrottleMs,
  );

  async function touch(key: StoredApiKey, at: Date): Promise<void> {
    if (!isTouchDue(key.lastUsedAt, at, throttleMs)) return;
    try {
      await config.store.touch(key.id, at);
    } catch (error) {
      onTouchError(error);
    }
  }

  return {
    async verify(token, options = {}) {
      if (!config.format.isWellFormed(token)) {
        return failure(API_KEY_VERIFY_CODE.malformed);
      }
      const key = await config.store.findByHash(await hash(token));
      if (key === null) return failure(API_KEY_VERIFY_CODE.unknown);
      if (!key.enabled) return failure(API_KEY_VERIFY_CODE.disabled);
      if (key.expiresAt === null) return failure(API_KEY_VERIFY_CODE.no_expiry);
      const at = now();
      if (key.expiresAt.getTime() <= at.getTime()) {
        return failure(API_KEY_VERIFY_CODE.expired);
      }
      const { owner } = key;
      if (owner === null || !(await config.store.ownerExists(owner))) {
        return failure(API_KEY_VERIFY_CODE.owner_gone);
      }
      if (missingScope(key.scopes, options.scopes ?? [])) {
        return failure(API_KEY_VERIFY_CODE.insufficient_scope);
      }
      await touch(key, at);
      return {
        ok: true,
        principal: {
          keyId: key.id,
          owner,
          scopes: key.scopes,
          expiresAt: key.expiresAt,
        },
      };
    },
  };
}
