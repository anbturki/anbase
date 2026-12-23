import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ApiKeyVerifierPort } from "@anbase/auth";
import type { AuthAnswers } from "../src/modules/auth";
import {
  type Caller,
  createRuntime,
  type Runtime,
} from "./auth-runtime-harness";

const ANSWERS: AuthAnswers = {
  organizations: true,
  apiKeys: true,
  apiKeyOrgBinding: "member",
  methods: ["password"],
};

function isVerifier(value: unknown): value is ApiKeyVerifierPort {
  return typeof value === "object" && value !== null && "verify" in value;
}

describe("a departed member's keys are deleted", () => {
  let runtime: Runtime;
  let verifier: ApiKeyVerifierPort;
  let owner: Caller;
  let organizationId = "";

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS);
    const lib = await runtime.importLib("api-key-verifier.ts");
    const create = lib.createApiKeyVerifierAdapter;
    if (typeof create !== "function") throw new Error("no verifier factory");
    const made: unknown = create({ warn: () => undefined });
    if (!isVerifier(made)) throw new Error("not a verifier");
    verifier = made;
    owner = await runtime.signUp("owner@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    organizationId = String(created.body.id);
  });

  afterAll(() => runtime.cleanup());

  async function orgKey(caller: Caller): Promise<string> {
    const created = await runtime.post(
      "/api-key/create",
      { configId: "organization", organizationId },
      caller,
    );
    return String(created.body.key);
  }

  async function memberWithKey(
    email: string,
  ): Promise<{ caller: Caller; key: string }> {
    const caller = await runtime.signUp(email);
    runtime.rows("member").push({
      id: `member-${caller.userId}`,
      organizationId,
      userId: caller.userId,
      role: "owner",
      createdAt: new Date(),
    });
    return { caller, key: await orgKey(caller) };
  }

  function keysOf(userId: string): number {
    return runtime
      .rows("apikey")
      .filter(
        (row) => row.userId === userId && row.organizationId === organizationId,
      ).length;
  }

  async function codeOf(key: string): Promise<string> {
    const result = await verifier.verify(key);
    return result.ok ? "ok" : result.code;
  }

  test("leaving or being removed deletes that member's keys, and no one else's", async () => {
    const ownKey = await orgKey(owner);
    const leaver = await memberWithKey("leaver@example.com");
    const removed = await memberWithKey("removed@example.com");
    expect([
      keysOf(leaver.caller.userId),
      keysOf(removed.caller.userId),
    ]).toEqual([1, 1]);

    await runtime.post(
      "/organization/leave",
      { organizationId },
      leaver.caller,
    );
    await runtime.post(
      "/organization/remove-member",
      { memberIdOrEmail: `member-${removed.caller.userId}`, organizationId },
      owner,
    );
    expect([
      keysOf(leaver.caller.userId),
      keysOf(removed.caller.userId),
    ]).toEqual([0, 0]);
    // Gone, not only refused, so switching apiKeyOrgBinding to organization
    // later cannot bring the key back.
    expect(await codeOf(removed.key)).toBe("unknown");
    expect(await codeOf(leaver.key)).toBe("unknown");
    expect(await codeOf(ownKey)).toBe("ok");
  });
});
