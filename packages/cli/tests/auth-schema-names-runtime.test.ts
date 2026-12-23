import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import { resolveSchemaNames } from "../src/modules/auth/schema-names";
import { modelOptions } from "../src/modules/auth/schema-names-source";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  type Runtime,
} from "./auth-runtime-harness";

// Every model the answers generate renamed, and a field of each plugin.
const RENAMED: AuthAnswers = {
  organizations: true,
  personalOrgOnSignUp: true,
  apiKeys: true,
  methods: ["password"],
  modelNames:
    "user=accountUser,session=userSession,account=userLogin,verification=userCheck,organization=workspace,member=workspaceMember,invitation=workspaceInvitation,apikey=workspaceKey,rateLimit=authRateLimit",
  fieldNames:
    "user.email=emailAddress,session.activeOrganizationId=activeWorkspaceId,member.organizationId=workspaceId,invitation.organizationId=workspaceId,organization.personalOwnerId=personalOwner,apikey.referenceId=ownerRef,apikey.organizationId=workspaceId,apikey.userId=makerId,rateLimit.key=bucket",
  additionalFields:
    "user.plan=string:default=free,user.nickname=string:input,organization.tier=string:default=basic",
};

// The database rate limiter under its renamed model, as auth-security.ts sets it.
const RATE_LIMIT = modelOptions(resolveSchemaNames(RENAMED), "rateLimit");

const quietLogger = { warn: () => undefined };

function hasFunction<K extends string>(
  value: unknown,
  key: K,
): value is Record<K, (...args: unknown[]) => unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, key) === "function"
  );
}

let runtime: Runtime;
let owner: Caller;
let workspaceId = "";

beforeAll(async () => {
  runtime = await createRuntime(RENAMED, async () => ({
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      modelName: RATE_LIMIT.modelName,
      fields: RATE_LIMIT.fields,
    },
  }));
  owner = await runtime.signUp("owner@example.com");
  const created = await runtime.post(
    "/organization/create",
    { name: "Acme", slug: "acme" },
    owner,
  );
  expectOk(created);
  workspaceId = String(created.body.id);
});

afterAll(() => runtime.cleanup());

describe("renamed models and fields, on a real better-auth", () => {
  test("sign-up writes the renamed user, session and account tables and columns", () => {
    const user = runtime.rows("user").find((row) => row.id === owner.userId);
    expect({
      email: user?.emailAddress,
      tables: Object.keys(runtime.tables).sort(),
      sessions: runtime.rows("session").length,
      logins: runtime.rows("account").length,
    }).toEqual({
      email: "owner@example.com",
      tables: [
        "accountUser",
        "authRateLimit",
        "userCheck",
        "userLogin",
        "userSession",
        "workspace",
        "workspaceInvitation",
        "workspaceKey",
        "workspaceMember",
      ],
      sessions: 1,
      logins: 1,
    });
  });

  test("organizations and memberships land in the renamed tables and columns", () => {
    const members = runtime
      .rows("member")
      .filter((row) => row.workspaceId === workspaceId);
    expect(members.map((row) => [row.userId, row.role])).toEqual([
      [owner.userId, "owner"],
    ]);
  });

  test("the personal organization is marked in the renamed column and still guarded", async () => {
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwner === owner.userId);
    expect(personal?.slug).toBe(`personal-${owner.userId}`);
    expectRefused(
      await runtime.post(
        "/organization/invite-member",
        {
          email: "friend@example.com",
          role: "member",
          organizationId: personal?.id,
        },
        owner,
      ),
      "A personal organization cannot have other members.",
    );
    expectRefused(
      await runtime.post(
        "/organization/leave",
        { organizationId: personal?.id },
        owner,
      ),
      "You cannot leave your personal organization.",
    );
  });

  test("the role-rank guard and invitations read the renamed tables", async () => {
    const admin = await runtime.signUp("admin@example.com");
    runtime.rows("member").push({
      id: "member-admin",
      workspaceId,
      userId: admin.userId,
      role: "admin",
      createdAt: new Date(),
    });
    expectRefused(
      await runtime.post(
        "/organization/invite-member",
        {
          email: "boss@example.com",
          role: "owner",
          organizationId: workspaceId,
        },
        admin,
      ),
      "You can't give a role above your own.",
    );
    expectOk(
      await runtime.post(
        "/organization/invite-member",
        {
          email: "new@example.com",
          role: "member",
          organizationId: workspaceId,
        },
        admin,
      ),
    );
    const invitation = runtime
      .rows("invitation")
      .find((row) => row.email === "new@example.com");
    expect(invitation?.workspaceId).toBe(workspaceId);
    const mail = await runtime.importLib("auth-email.ts");
    const sent: unknown = mail.sent;
    const last: unknown = Array.isArray(sent) ? sent.at(-1) : undefined;
    expect({
      kind: Reflect.get(Object(last), "kind"),
      to: Reflect.get(Object(last), "to"),
      subject: Reflect.get(Object(last), "subject"),
      text: Reflect.get(Object(last), "text"),
    }).toEqual({
      kind: "invitation",
      to: "new@example.com",
      subject: "You're invited to join a workspace",
      text: `You're invited to join Acme.\n\nOpen the invitation: http://localhost:3000/auth/invitation?id=${String(invitation?.id)}\n`,
    });
  });

  test("the organization guard finds a membership through the renamed table", async () => {
    const lib = await runtime.importLib("organization-guard.ts");
    const guard: unknown = lib.organizationGuard;
    if (!hasFunction(guard, "require")) throw new Error("no guard");
    const membership: unknown = await guard.require({
      organizationId: workspaceId,
      userId: owner.userId,
    });
    expect(Reflect.get(Object(membership), "role")).toBe("owner");
  });

  test("an organization key binds to the renamed columns and verifies", async () => {
    const created = await runtime.post(
      "/api-key/create",
      { configId: "organization", organizationId: workspaceId },
      owner,
    );
    expectOk(created);
    const row = runtime
      .rows("apikey")
      .find((key) => key.id === created.body.id);
    expect({
      ownerRef: row?.ownerRef,
      workspaceId: row?.workspaceId,
      makerId: row?.makerId,
    }).toEqual({ ownerRef: workspaceId, workspaceId, makerId: null });
    const lib = await runtime.importLib("api-key-verifier.ts");
    if (!hasFunction(lib, "createApiKeyVerifierAdapter")) {
      throw new Error("no verifier factory");
    }
    const made: unknown = lib.createApiKeyVerifierAdapter(quietLogger);
    if (!hasFunction(made, "verify")) throw new Error("not a verifier");
    const result: unknown = await made.verify(String(created.body.key));
    expect(Reflect.get(Object(result), "ok")).toBe(true);
  });

  test("the active organization lands in the renamed session column", async () => {
    expectOk(
      await runtime.post(
        "/organization/set-active",
        { organizationId: workspaceId },
        owner,
      ),
    );
    const active = runtime.rows("session").map((row) => row.activeWorkspaceId);
    expect(active).toContain(workspaceId);
  });

  test("the database rate limiter counts in the renamed table and column", () => {
    const buckets = runtime.rows("rateLimit");
    expect(buckets.length > 0).toBe(true);
    expect(buckets.every((row) => typeof row.bucket === "string")).toBe(true);
  });
});

describe("extra columns, on a real better-auth", () => {
  test("a client cannot set a column without :input; its default applies", async () => {
    const signedUp = await runtime.post("/sign-up/email", {
      email: "extra@example.com",
      password: "password1234",
      name: "Extra",
      plan: "pro",
      nickname: "Nick",
    });
    expectOk(signedUp);
    const user = runtime
      .rows("user")
      .find((row) => row.emailAddress === "extra@example.com");
    expect({ plan: user?.plan, nickname: user?.nickname }).toEqual({
      plan: "free",
      nickname: "Nick",
    });
    expectRefused(
      await runtime.post("/update-user", { plan: "pro" }, owner),
      "plan is not allowed to be set",
    );
  });

  test("an organization's extra column takes its default", () => {
    const workspace = runtime
      .rows("organization")
      .find((row) => row.id === workspaceId);
    expect(workspace?.tier).toBe("basic");
  });
});
