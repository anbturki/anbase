import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";
import { parseAnswers } from "../src/answers";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveOrganizations } from "../src/modules/auth/answers";
import {
  ORGANIZATION_STATEMENTS,
  PERMISSION_SET_STATEMENTS,
} from "../src/modules/auth/organization-statements";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  type Runtime,
} from "./auth-runtime-harness";
import {
  BACKEND_LIB,
  TSC_TIMEOUT_MS,
  typecheckGeneratedAuth,
} from "./auth-typecheck-harness";

const ON = { organizations: true, roles: "owner,editor,viewer" } as const;
const ORG_PATH = "apps/backend/src/lib/auth-organization.ts";
const EDITOR =
  "editor=organization:update+invitation:create+member:create+ac:read";

function plan(rolePermissions: string, rolePermissionSets = "") {
  return resolveOrganizations({ ...ON, rolePermissions, rolePermissionSets });
}

describe("the statement anbase validates against", () => {
  test("is the installed better-auth's own", () => {
    expect(ORGANIZATION_STATEMENTS).toEqual(defaultStatements);
    expect(PERMISSION_SET_STATEMENTS).toEqual({
      owner: ownerAc.statements,
      admin: adminAc.statements,
      member: memberAc.statements,
    });
  });
});

describe("auth.rolePermissions", () => {
  test("empty leaves every role on its set", () => {
    expect(plan("")?.rolePermissions).toEqual(new Map());
    expect(resolveOrganizations(ON)?.rolePermissions).toEqual(new Map());
  });

  test("a role gets exactly the named permissions, in better-auth's order", () => {
    expect(plan(EDITOR)?.rolePermissions).toEqual(
      new Map([
        [
          "editor",
          {
            organization: ["update"],
            member: ["create"],
            invitation: ["create"],
            ac: ["read"],
          },
        ],
      ]),
    );
    expect(
      plan("editor=member:delete+member:create+ac:read")?.rolePermissions.get(
        "editor",
      ),
    ).toEqual({ member: ["create", "delete"], ac: ["read"] });
  });

  test("an unknown resource or action is refused, naming the valid ones", () => {
    expect(() => plan("editor=billing:update")).toThrow(
      "auth: rolePermissions gives editor billing:update; billing is not a resource, use one of organization, member, invitation, team, ac.",
    );
    expect(() => plan("editor=member:read")).toThrow(
      "auth: rolePermissions gives editor member:read; member takes create, update, delete.",
    );
  });

  test("malformed entries, unknown roles and repeats are refused", () => {
    for (const value of [
      "editor",
      "editor=",
      "editor=member",
      "editor=member:create,",
      "Editor=member:create",
      "editor=member:create;viewer=ac:read",
    ]) {
      expect(() => plan(value)).toThrow("auth: rolePermissions must be");
    }
    expect(() => plan("admin=ac:read")).toThrow(
      "auth: rolePermissions names admin, which is not one of roles (owner, editor, viewer).",
    );
    expect(() => plan("viewer=ac:read,viewer=ac:read")).toThrow(
      "auth: rolePermissions names viewer more than once.",
    );
    expect(() => plan("viewer=ac:read+ac:read")).toThrow(
      "auth: rolePermissions gives viewer ac:read more than once.",
    );
  });

  test("a role named in both answers is refused", () => {
    expect(() => plan(EDITOR, "editor=member")).toThrow(
      "auth: rolePermissionSets names editor, which rolePermissions also names; keep it in one.",
    );
  });

  test("a role may not hold a permission a role above it lacks", () => {
    expect(() => plan("editor=organization:update")).toThrow(
      "auth: rolePermissions gives viewer ac:read, which editor above it does not have.",
    );
    expect(() =>
      plan("editor=member:create+ac:read,viewer=member:delete"),
    ).toThrow(
      "auth: rolePermissions gives viewer member:delete, which editor above it does not have.",
    );
    expect(() => plan("owner=ac:read")).toThrow(
      "auth: rolePermissions gives editor",
    );
  });

  test("a custom role leaves the canned sets' rank check to the others", () => {
    expect(plan(EDITOR, "viewer=member")?.permissionSets).toEqual([
      "owner",
      "admin",
      "member",
    ]);
  });

  test("--answer checks the shape", () => {
    expect(() =>
      parseAnswers(["auth.rolePermissions=editor:member"], [authModule]),
    ).toThrow();
    expect(
      parseAnswers([`auth.rolePermissions=${EDITOR}`], [authModule]),
    ).toEqual({ auth: { rolePermissions: EDITOR } });
  });
});

describe("the default render keeps the canned sets", () => {
  test("no defaultAc role and no defaultAc import", async () => {
    const runtime = await createRuntime({ ...ON, methods: ["password"] });
    const source = await Bun.file(`${runtime.dir}/${ORG_PATH}`).text();
    runtime.cleanup();
    expect(source).toContain(
      "  owner: ownerAc,\n  editor: adminAc,\n  viewer: memberAc,\n",
    );
    expect(source).not.toContain("defaultAc");
  });
});

describe(`the rendered roles with ${EDITOR}`, () => {
  const ANSWERS: AuthAnswers = {
    ...ON,
    rolePermissions: EDITOR,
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

  test("the file builds editor with defaultAc.newRole and imports it", async () => {
    const source = await Bun.file(`${runtime.dir}/${ORG_PATH}`).text();
    expect(source).toContain(
      '  editor: defaultAc.newRole({\n    organization: ["update"],\n    member: ["create"],\n    invitation: ["create"],\n    ac: ["read"],\n  }),\n',
    );
    expect(source).toContain(
      "import {\n  defaultAc,\n  memberAc,\n  ownerAc,\n} from",
    );
  });

  test("the editor updates the organization and invites, which member cannot", async () => {
    expectOk(
      await runtime.post(
        "/organization/update",
        { organizationId, data: { name: "Acme Two" } },
        editor,
      ),
    );
    expectOk(
      await runtime.post(
        "/organization/invite-member",
        { email: "new@example.com", role: "viewer", organizationId },
        editor,
      ),
    );
    expectRefused(
      await runtime.post(
        "/organization/update",
        { organizationId, data: { name: "Acme Three" } },
        viewer,
      ),
      "You are not allowed to update this organization",
    );
  });

  test("the editor cannot remove members, as admin could, or delete the organization", async () => {
    expectRefused(
      await runtime.post(
        "/organization/remove-member",
        { memberIdOrEmail: "member-viewer", organizationId },
        editor,
      ),
      "You are not allowed to delete this member",
    );
    expectRefused(
      await runtime.post("/organization/delete", { organizationId }, editor),
      "You are not allowed to delete this organization",
    );
  });
});

describe("the rendered custom role type-checks against better-auth", () => {
  test(
    "defaultAc.newRole takes every permission the answer allows",
    async () => {
      const every =
        "editor=organization:update+organization:delete+member:create+member:update+member:delete+invitation:create+invitation:cancel+team:create+team:update+team:delete+ac:create+ac:read+ac:update+ac:delete";
      const result = await typecheckGeneratedAuth(
        { ...ON, rolePermissions: every, rolePermissionSets: "viewer=member" },
        { [`${BACKEND_LIB}/probe.ts`]: "export {};\n" },
      );
      expect({ exitCode: result.exitCode, output: result.output }).toEqual({
        exitCode: 0,
        output: "",
      });
    },
    TSC_TIMEOUT_MS,
  );
});
