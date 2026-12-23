import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ApiKeyVerifierPort, ApiKeyVerifyResult } from "@anbase/auth";
import { parseAnswers } from "../src/answers";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveApiKeys } from "../src/modules/auth/answers";
import {
  type Caller,
  createRuntime,
  type Runtime,
} from "./auth-runtime-harness";

const KEYS = {
  organizations: true,
  apiKeys: true,
  methods: ["password"],
} as const satisfies AuthAnswers;

const quietLogger = { warn: () => undefined };

function isVerifier(value: unknown): value is ApiKeyVerifierPort {
  return typeof value === "object" && value !== null && "verify" in value;
}

async function verifierOf(runtime: Runtime): Promise<ApiKeyVerifierPort> {
  const lib = await runtime.importLib("api-key-verifier.ts");
  const create = lib.createApiKeyVerifierAdapter;
  if (typeof create !== "function") throw new Error("no verifier factory");
  const verifier: unknown = create(quietLogger);
  if (!isVerifier(verifier)) throw new Error("not a verifier");
  return verifier;
}

function codeOf(result: ApiKeyVerifyResult): string {
  return result.ok ? "ok" : result.code;
}

function removeRows(
  runtime: Runtime,
  model: string,
  match: (row: Record<string, unknown>) => boolean,
): void {
  const rows = runtime.rows(model);
  const kept = rows.filter((row) => !match(row));
  rows.splice(0, rows.length, ...kept);
}

interface Setup {
  readonly runtime: Runtime;
  readonly verifier: ApiKeyVerifierPort;
  readonly owner: Caller;
  readonly organizationId: string;
}

async function setUp(answers: AuthAnswers): Promise<Setup> {
  const runtime = await createRuntime(answers);
  const owner = await runtime.signUp(
    `owner-${crypto.randomUUID()}@example.com`,
  );
  const created = await runtime.post(
    "/organization/create",
    { name: "Acme", slug: `acme-${crypto.randomUUID()}` },
    owner,
  );
  return {
    runtime,
    verifier: await verifierOf(runtime),
    owner,
    organizationId: String(created.body.id),
  };
}

function keyRow(
  runtime: Runtime,
  id: unknown,
): Record<string, unknown> | undefined {
  return runtime.rows("apikey").find((row) => row.id === id);
}

describe("auth.apiKeyOrgBinding", () => {
  test("defaults to organization; member needs organization keys", () => {
    expect(resolveApiKeys(KEYS, "demo")?.orgBinding).toBe("organization");
    expect(() =>
      resolveApiKeys(
        { ...KEYS, apiKeyOrgScoped: false, apiKeyOrgBinding: "member" },
        "demo",
      ),
    ).toThrow("auth: apiKeyOrgBinding=member needs apiKeyOrgScoped=true");
    expect(() =>
      parseAnswers(["auth.apiKeyOrgBinding=team"], [authModule]),
    ).toThrow();
  });
});

describe("user keys and the default organization binding", () => {
  let setup: Setup;

  beforeAll(async () => {
    setup = await setUp(KEYS);
  });

  afterAll(() => setup.runtime.cleanup());

  test("a user key records its user and stops verifying once the user is gone", async () => {
    const { runtime, verifier, owner } = setup;
    const created = await runtime.post("/api-key/create", {}, owner);
    expect(keyRow(runtime, created.body.id)?.userId).toBe(owner.userId);
    const token = String(created.body.key);
    expect(codeOf(await verifier.verify(token))).toBe("ok");
    const kept = runtime.rows("user").filter((row) => row.id === owner.userId);
    removeRows(runtime, "user", (row) => row.id === owner.userId);
    expect(codeOf(await verifier.verify(token))).toBe("owner_gone");
    runtime.rows("user").push(...kept);
  });

  test("an organization key acts for the organization, not its maker", async () => {
    const { runtime, verifier, owner, organizationId } = setup;
    const created = await runtime.post(
      "/api-key/create",
      { configId: "organization", organizationId },
      owner,
    );
    const row = keyRow(runtime, created.body.id);
    expect({
      userId: row?.userId,
      organizationId: row?.organizationId,
    }).toEqual({ userId: null, organizationId });
    const result = await verifier.verify(String(created.body.key));
    expect(result.ok && result.principal.owner).toEqual({
      kind: "organization",
      organizationId,
    });
    removeRows(runtime, "organization", (org) => org.id === organizationId);
    expect(codeOf(await verifier.verify(String(created.body.key)))).toBe(
      "owner_gone",
    );
  });
});

describe("apiKeyOrgBinding=member", () => {
  let setup: Setup;

  beforeAll(async () => {
    setup = await setUp({ ...KEYS, apiKeyOrgBinding: "member" });
  });

  afterAll(() => setup.runtime.cleanup());

  test("an organization key carries its maker and ends when they leave", async () => {
    const { runtime, verifier, owner, organizationId } = setup;
    const created = await runtime.post(
      "/api-key/create",
      { configId: "organization", organizationId },
      owner,
    );
    const row = keyRow(runtime, created.body.id);
    expect({
      userId: row?.userId,
      organizationId: row?.organizationId,
    }).toEqual({ userId: owner.userId, organizationId });
    const token = String(created.body.key);
    const result = await verifier.verify(token);
    expect(result.ok && result.principal.owner).toEqual({
      kind: "member",
      userId: owner.userId,
      organizationId,
    });
    removeRows(runtime, "member", (member) => member.userId === owner.userId);
    expect(codeOf(await verifier.verify(token))).toBe("owner_gone");
  });

  test("a key with no recorded maker is refused", async () => {
    const { runtime, verifier, owner, organizationId } = setup;
    runtime.rows("member").push({
      id: "m-2",
      organizationId,
      userId: owner.userId,
      role: "owner",
      createdAt: new Date(),
    });
    const created = await runtime.post(
      "/api-key/create",
      { configId: "organization", organizationId },
      owner,
    );
    const row = keyRow(runtime, created.body.id);
    if (row) row.userId = null;
    expect(codeOf(await verifier.verify(String(created.body.key)))).toBe(
      "owner_gone",
    );
  });
});
