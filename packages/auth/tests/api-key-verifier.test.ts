import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  API_KEY_OWNER_KIND,
  type ApiKeyOwner,
  type ApiKeyStorePort,
  type ApiKeyVerifyCode,
  createApiKeyFormat,
  createApiKeyVerifier,
  DEFAULT_API_KEY_VERIFIER,
  hashApiKey,
  type StoredApiKey,
} from "../src/index";

const format = createApiKeyFormat({ prefix: "demo_" });
const NOW = new Date("2026-06-01T00:00:00Z");
const LATER = new Date("2026-12-01T00:00:00Z");
const MINUTE = 60 * 1000;

function stored(overrides: Partial<StoredApiKey> = {}): StoredApiKey {
  return {
    id: "key_1",
    owner: { kind: API_KEY_OWNER_KIND.user, userId: "user_1" },
    scopes: ["read"],
    enabled: true,
    expiresAt: LATER,
    lastUsedAt: null,
    ...overrides,
  };
}

interface FakeStore extends ApiKeyStorePort {
  readonly lookups: string[];
  readonly touches: { id: string; at: Date }[];
  readonly ownerChecks: ApiKeyOwner[];
}

function storeFor(
  token: string,
  key: StoredApiKey | null,
  ownerExists = true,
): FakeStore {
  const lookups: string[] = [];
  const touches: { id: string; at: Date }[] = [];
  const ownerChecks: ApiKeyOwner[] = [];
  return {
    lookups,
    touches,
    ownerChecks,
    async findByHash(hash) {
      lookups.push(hash);
      return hash === (await hashApiKey(token)) ? key : null;
    },
    async ownerExists(owner) {
      ownerChecks.push(owner);
      return ownerExists;
    },
    async touch(id, at) {
      touches.push({ id, at });
    },
  };
}

function verifierFor(
  store: ApiKeyStorePort,
  at: Date = NOW,
  throttleMs?: number,
) {
  return createApiKeyVerifier({
    format,
    store,
    now: () => at,
    lastUsedThrottleMs: throttleMs,
  });
}

describe("hashApiKey", () => {
  test("is SHA-256 base64url without padding, as better-auth stores it", async () => {
    const expected = createHash("sha256")
      .update("demo_key")
      .digest("base64url");
    expect(await hashApiKey("demo_key")).toBe(expected);
  });
});

describe("createApiKeyVerifier", () => {
  test("a valid key yields its principal and records its use", async () => {
    const token = format.generate();
    const store = storeFor(token, stored());
    const result = await verifierFor(store).verify(token, { scopes: ["read"] });
    expect(result).toEqual({
      ok: true,
      principal: {
        keyId: "key_1",
        owner: { kind: "user", userId: "user_1" },
        scopes: ["read"],
        expiresAt: LATER,
      },
    });
    expect(store.touches).toEqual([{ id: "key_1", at: NOW }]);
  });

  test("an organization-owned key carries its organization", async () => {
    const token = format.generate();
    const owner = {
      kind: API_KEY_OWNER_KIND.organization,
      organizationId: "org_1",
    };
    const result = await verifierFor(storeFor(token, stored({ owner }))).verify(
      token,
    );
    expect(result.ok && result.principal.owner).toEqual(owner);
  });

  test("a member-bound key carries its user and organization", async () => {
    const token = format.generate();
    const owner = {
      kind: API_KEY_OWNER_KIND.member,
      userId: "user_1",
      organizationId: "org_1",
    };
    const store = storeFor(token, stored({ owner }));
    const result = await verifierFor(store).verify(token);
    expect(result.ok && result.principal.owner).toEqual(owner);
    expect(store.ownerChecks).toEqual([owner]);
  });

  test("a key whose owner is gone or unknown is owner_gone and records no use", async () => {
    const token = format.generate();
    const gone = storeFor(token, stored(), false);
    expect(await verifierFor(gone).verify(token)).toEqual({
      ok: false,
      code: "owner_gone",
    });
    expect(gone.ownerChecks).toEqual([{ kind: "user", userId: "user_1" }]);
    expect(gone.touches).toEqual([]);

    const unnamed = storeFor(token, stored({ owner: null }));
    expect(await verifierFor(unnamed).verify(token)).toEqual({
      ok: false,
      code: "owner_gone",
    });
    expect(unnamed.ownerChecks).toEqual([]);
  });

  test("a malformed token never reaches the store", async () => {
    const token = format.generate();
    const store = storeFor(token, stored());
    const last = token.endsWith("0") ? "1" : "0";
    const result = await verifierFor(store).verify(
      `${token.slice(0, -1)}${last}`,
    );
    expect(result).toEqual({ ok: false, code: "malformed" });
    expect(store.lookups).toEqual([]);
  });

  test("each refusal has its code and records no use", async () => {
    const token = format.generate();
    const cases: [StoredApiKey | null, ApiKeyVerifyCode][] = [
      [null, "unknown"],
      [stored({ enabled: false }), "disabled"],
      [stored({ expiresAt: null }), "no_expiry"],
      [stored({ expiresAt: NOW }), "expired"],
    ];
    for (const [key, code] of cases) {
      const store = storeFor(token, key);
      expect(await verifierFor(store).verify(token)).toEqual({
        ok: false,
        code,
      });
      expect(store.touches).toEqual([]);
    }
  });

  test("a missing scope is insufficient_scope", async () => {
    const token = format.generate();
    const store = storeFor(token, stored({ scopes: ["read"] }));
    expect(
      await verifierFor(store).verify(token, { scopes: ["read", "write"] }),
    ).toEqual({
      ok: false,
      code: "insufficient_scope",
    });
  });

  test("last use is written at most once per throttle window", async () => {
    const token = format.generate();
    const recent = new Date(NOW.getTime() - MINUTE);
    const store = storeFor(token, stored({ lastUsedAt: recent }));
    await verifierFor(store).verify(token);
    expect(store.touches).toEqual([]);

    const stale = new Date(
      NOW.getTime() - DEFAULT_API_KEY_VERIFIER.lastUsedThrottleMs,
    );
    const staleStore = storeFor(token, stored({ lastUsedAt: stale }));
    await verifierFor(staleStore).verify(token);
    expect(staleStore.touches).toHaveLength(1);
  });

  test("a throttle of 0 writes every use; the window is configurable", async () => {
    const token = format.generate();
    const recent = new Date(NOW.getTime() - 1);
    const every = storeFor(token, stored({ lastUsedAt: recent }));
    await verifierFor(every, NOW, 0).verify(token);
    expect(every.touches).toHaveLength(1);

    const wide = storeFor(
      token,
      stored({ lastUsedAt: new Date(NOW.getTime() - 10 * MINUTE) }),
    );
    await verifierFor(wide, NOW, 60 * MINUTE).verify(token);
    expect(wide.touches).toEqual([]);
  });

  test("a failed last-use write rethrows by default, or goes to onTouchError", async () => {
    const token = format.generate();
    const failing: ApiKeyStorePort = {
      findByHash: async () => stored(),
      ownerExists: async () => true,
      touch: async () => {
        throw new Error("db down");
      },
    };
    await expect(verifierFor(failing).verify(token)).rejects.toThrow("db down");

    const seen: unknown[] = [];
    const tolerant = createApiKeyVerifier({
      format,
      store: failing,
      now: () => NOW,
      onTouchError: (error) => seen.push(error),
    });
    expect((await tolerant.verify(token)).ok).toBe(true);
    expect(seen).toHaveLength(1);
  });

  test("rejects a negative throttle", () => {
    expect(() => verifierFor(storeFor("", null), NOW, -1)).toThrow("0 or more");
  });
});
