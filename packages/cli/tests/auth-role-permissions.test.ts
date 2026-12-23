import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { parseAnswers } from "../src/answers";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveOrganizations } from "../src/modules/auth/answers";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  type Runtime,
} from "./auth-runtime-harness";

const ON = { organizations: true, roles: "owner,editor,viewer" } as const;
const ORG_PATH = "apps/backend/src/lib/auth-organization.ts";

describe("auth.rolePermissionSets", () => {
  test("empty keeps the sets by rank", () => {
    expect(resolveOrganizations(ON)?.permissionSets).toEqual([
      "owner",
      "admin",
      "member",
    ]);
    expect(
      resolveOrganizations({ ...ON, rolePermissionSets: "" })?.permissionSets,
    ).toEqual(["owner", "admin", "member"]);
  });

  test("a role named in the answer gets that set; the rest keep theirs", () => {
    expect(
      resolveOrganizations({ ...ON, rolePermissionSets: "editor=member" })
        ?.permissionSets,
    ).toEqual(["owner", "member", "member"]);
  });

  test("unknown roles, repeats and a set stronger than a role above it are refused", () => {
    expect(() =>
      resolveOrganizations({ ...ON, rolePermissionSets: "admin=member" }),
    ).toThrow(
      "auth: rolePermissionSets names admin, which is not one of roles (owner, editor, viewer).",
    );
    expect(() =>
      resolveOrganizations({
        ...ON,
        rolePermissionSets: "editor=member,editor=admin",
      }),
    ).toThrow("auth: rolePermissionSets names editor more than once.");
    expect(() =>
      resolveOrganizations({
        ...ON,
        rolePermissionSets: "editor=member,viewer=admin",
      }),
    ).toThrow(
      "auth: rolePermissionSets gives viewer admin, stronger than editor above it (member).",
    );
    expect(() =>
      resolveOrganizations({ ...ON, rolePermissionSets: "editor=root" }),
    ).toThrow("auth: rolePermissionSets must be");
  });

  test("--answer checks the shape", () => {
    expect(() =>
      parseAnswers(["auth.rolePermissionSets=editor:member"], [authModule]),
    ).toThrow();
    expect(
      parseAnswers(["auth.rolePermissionSets=editor=member"], [authModule]),
    ).toEqual({ auth: { rolePermissionSets: "editor=member" } });
  });
});

describe("the rendered roles with editor=member", () => {
  const ANSWERS: AuthAnswers = {
    ...ON,
    rolePermissionSets: "owner=owner,editor=member,viewer=member",
    methods: ["password"],
  };
  let runtime: Runtime;
  let owner: Caller;
  let editor: Caller;
  let viewer: Caller;
  let organizationId = "";

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS);
    owner = await runtime.signUp("owner@example.com");
    editor = await runtime.signUp("editor@example.com");
    viewer = await runtime.signUp("viewer@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    organizationId = String(created.body.id);
    for (const [caller, role] of [
      [editor, "editor"],
      [viewer, "viewer"],
    ] as const) {
      runtime.rows("member").push({
        id: `member-${role}`,
        organizationId,
        userId: caller.userId,
        role,
        createdAt: new Date(),
      });
    }
  });

  afterAll(() => runtime.cleanup());

  test("the file maps editor to memberAc and imports only the sets used", async () => {
    const source = await Bun.file(`${runtime.dir}/${ORG_PATH}`).text();
    expect(source).toContain(
      "  owner: ownerAc,\n  editor: memberAc,\n  viewer: memberAc,\n",
    );
    expect(source).toContain("import {\n  memberAc,\n  ownerAc,\n} from");
  });

  test("an editor can no longer invite, change or remove members", async () => {
    expectRefused(
      await runtime.post(
        "/organization/invite-member",
        { email: "new@example.com", role: "viewer", organizationId },
        editor,
      ),
      "You are not allowed to invite users to this organization",
    );
    expectRefused(
      await runtime.post(
        "/organization/update-member-role",
        { memberId: "member-viewer", role: "editor", organizationId },
        editor,
      ),
      "You are not allowed to update this member",
    );
    expectRefused(
      await runtime.post(
        "/organization/remove-member",
        { memberIdOrEmail: "member-viewer", organizationId },
        editor,
      ),
      "You are not allowed to delete this member",
    );
  });

  test("the owner still manages members", async () => {
    expectOk(
      await runtime.post(
        "/organization/invite-member",
        { email: "new@example.com", role: "viewer", organizationId },
        owner,
      ),
    );
  });
});
