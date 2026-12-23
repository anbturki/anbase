import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import { resolveOrganizations } from "../src/modules/auth/answers";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  loggedLines,
  type Runtime,
} from "./auth-runtime-harness";

const ANSWERS: AuthAnswers = {
  organizations: true,
  personalOrgOnSignUp: true,
  methods: ["password"],
};
const PASSWORD = "password1234";

describe("auth.personalOrgProtection", () => {
  test("defaults to true", () => {
    expect(resolveOrganizations(ANSWERS)?.personalOrgProtection).toBe(true);
  });
});

describe("the personal organization", () => {
  let runtime: Runtime;
  let owner: Caller;

  function personalOf(userId: string): Record<string, unknown>[] {
    return runtime
      .rows("organization")
      .filter((row) => row.personalOwnerId === userId);
  }

  function signIn(email: string) {
    return runtime.post("/sign-in/email", { email, password: PASSWORD });
  }

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS, async () => ({
      user: { deleteUser: { enabled: true } },
    }));
    owner = await runtime.signUp("owner@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("sign-up makes one, marked with its owner, the owner its creator-role member", () => {
    const [personal] = personalOf(owner.userId);
    expect(personal?.slug).toBe(`personal-${owner.userId}`);
    const members = runtime
      .rows("member")
      .filter((row) => row.organizationId === personal?.id);
    expect(members.map((row) => [row.userId, row.role])).toEqual([
      [owner.userId, "owner"],
    ]);
  });

  test("inviting into it, deleting it and leaving it are refused", async () => {
    const organizationId = String(personalOf(owner.userId)[0]?.id);
    expectRefused(
      await runtime.post(
        "/organization/invite-member",
        { email: "friend@example.com", role: "member", organizationId },
        owner,
      ),
      "A personal organization cannot have other members.",
    );
    expectRefused(
      await runtime.post("/organization/delete", { organizationId }, owner),
      "A personal organization is deleted with its user.",
    );
    expectRefused(
      await runtime.post("/organization/leave", { organizationId }, owner),
      "You cannot leave your personal organization.",
    );
  });

  test("the marker cannot be set or cleared through the API", async () => {
    const organizationId = String(personalOf(owner.userId)[0]?.id);
    await runtime.post(
      "/organization/update",
      {
        organizationId,
        data: { name: "Renamed", slug: "renamed", personalOwnerId: null },
      },
      owner,
    );
    expect(personalOf(owner.userId)).toHaveLength(1);
    const created = await runtime.post(
      "/organization/create",
      { name: "Team", slug: "team", personalOwnerId: owner.userId },
      owner,
    );
    expectOk(created);
    expect(personalOf(owner.userId)).toHaveLength(1);
    expectOk(
      await runtime.post(
        "/organization/delete",
        { organizationId: created.body.id },
        owner,
      ),
    );
  });

  test("a sign-in makes a missing one, and marks an unmarked one instead of adding another", async () => {
    const user = await runtime.signUp("repair@example.com");
    const [personal] = personalOf(user.userId);
    const organizations = runtime.rows("organization");
    organizations.splice(organizations.indexOf(personal ?? {}), 1);
    expect(personalOf(user.userId)).toHaveLength(0);
    expectOk(await signIn("repair@example.com"));
    expect(personalOf(user.userId)).toHaveLength(1);

    const [again] = personalOf(user.userId);
    // As an adapter without the column returns it: no field at all.
    if (again) delete again.personalOwnerId;
    const before = runtime.rows("organization").length;
    expectOk(await signIn("repair@example.com"));
    expect({
      count: runtime.rows("organization").length,
      marked: personalOf(user.userId).length,
    }).toEqual({
      count: before,
      marked: 1,
    });
  });

  test("deleting the user deletes the personal organization", async () => {
    const user = await runtime.signUp("gone@example.com");
    expect(personalOf(user.userId)).toHaveLength(1);
    const deleted = await runtime.post(
      "/delete-user",
      { password: PASSWORD },
      user,
    );
    expect(deleted.body.message).toBe("User deleted");
    expect(personalOf(user.userId)).toHaveLength(0);
  });
});

describe("taking over a personal organization's slug", () => {
  let runtime: Runtime;

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS);
  });

  afterAll(() => runtime.cleanup());

  test("no one may create or rename an organization to a personal slug", async () => {
    const attacker = await runtime.signUp("attacker@example.com");
    expectRefused(
      await runtime.post(
        "/organization/create",
        { name: "Mine", slug: "personal-victim" },
        attacker,
      ),
      'Organization slugs starting with "personal-" are reserved.',
    );
    const team = await runtime.post(
      "/organization/create",
      { name: "Team", slug: "team" },
      attacker,
    );
    expectOk(team);
    expectRefused(
      await runtime.post(
        "/organization/update",
        { organizationId: team.body.id, data: { slug: "Personal-victim" } },
        attacker,
      ),
      'Organization slugs starting with "personal-" are reserved.',
    );
  });

  test("a personal organization may be saved with its own slug", async () => {
    const owner = await runtime.signUp("keeper@example.com");
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === owner.userId);
    expectOk(
      await runtime.post(
        "/organization/update",
        {
          organizationId: personal?.id,
          data: { name: "Mine", slug: `personal-${owner.userId}` },
        },
        owner,
      ),
    );
  });

  test("an unmarked organization with other members is never adopted", async () => {
    const owner = await runtime.signUp("shared@example.com");
    const organizations = runtime.rows("organization");
    const own = organizations.findIndex(
      (row) => row.personalOwnerId === owner.userId,
    );
    organizations.splice(own, 1);
    organizations.push({
      id: "shared-org",
      name: "Shared",
      slug: `personal-${owner.userId}`,
      createdAt: new Date(),
    });
    for (const [id, userId] of [
      ["m-owner", owner.userId],
      ["m-other", "someone-else"],
    ]) {
      runtime.rows("member").push({
        id,
        organizationId: "shared-org",
        userId,
        role: "owner",
        createdAt: new Date(),
      });
    }
    expectOk(
      await runtime.post("/sign-in/email", {
        email: "shared@example.com",
        password: PASSWORD,
      }),
    );
    const shared = organizations.find((row) => row.id === "shared-org");
    expect(shared?.personalOwnerId ?? null).toBeNull();
    // The repair made the personal organization beside it, on a free slug.
    const current = runtime.rows("organization");
    const personal = current.find(
      (row) => row.personalOwnerId === owner.userId,
    );
    expect(String(personal?.slug)).toMatch(
      new RegExp(`^personal-${owner.userId}-[0-9a-f]{8}$`),
    );
    const slugs = current.map((row) => String(row.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  test("the owner may set a personal slug of their own back; check-slug reports personal slugs taken", async () => {
    const owner = await runtime.signUp("restorer@example.com");
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === owner.userId);
    const rename = (slug: string) =>
      runtime.post(
        "/organization/update",
        { organizationId: personal?.id, data: { slug } },
        owner,
      );
    expectOk(await rename("mine"));
    expectOk(await rename(`personal-${owner.userId}`));
    expectRefused(
      await runtime.post(
        "/organization/check-slug",
        { slug: "personal-anyone" },
        owner,
      ),
      'Organization slugs starting with "personal-" are reserved.',
    );
  });

  test("the owner may not take another user's personal slug, nor put their own on another organization", async () => {
    const owner = await runtime.signUp("taker@example.com");
    const other = await runtime.signUp("other@example.com");
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === owner.userId);
    expectRefused(
      await runtime.post(
        "/organization/update",
        {
          organizationId: personal?.id,
          data: { slug: `personal-${other.userId}` },
        },
        owner,
      ),
      'Organization slugs starting with "personal-" are reserved.',
    );
    const team = await runtime.post(
      "/organization/create",
      { name: "Team", slug: "takers-team" },
      owner,
    );
    expectOk(team);
    expectRefused(
      await runtime.post(
        "/organization/update",
        {
          organizationId: team.body.id,
          data: { slug: `personal-${owner.userId}` },
        },
        owner,
      ),
      'Organization slugs starting with "personal-" are reserved.',
    );
  });
});

describe("members of a personal organization", () => {
  let runtime: Runtime;
  let owner: Caller;
  let organizationId = "";

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS);
    owner = await runtime.signUp("host@example.com");
    organizationId = String(
      runtime
        .rows("organization")
        .find((row) => row.personalOwnerId === owner.userId)?.id,
    );
  });

  afterAll(() => runtime.cleanup());

  test("an invitation made before protection cannot be accepted", async () => {
    const invitee = await runtime.signUp("invitee@example.com");
    const account = runtime
      .rows("user")
      .find((row) => row.id === invitee.userId);
    if (account) account.emailVerified = true;
    runtime.rows("invitation").push({
      id: "old-invitation",
      organizationId,
      email: "invitee@example.com",
      role: "member",
      status: "pending",
      inviterId: owner.userId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    });
    expectRefused(
      await runtime.post(
        "/organization/accept-invitation",
        { invitationId: "old-invitation" },
        invitee,
      ),
      "A personal organization cannot have other members.",
    );
    const joined = runtime
      .rows("member")
      .some(
        (row) =>
          row.userId === invitee.userId &&
          row.organizationId === organizationId,
      );
    expect(joined).toBe(false);
  });

  test("a guest already in it may leave; the owner may not", async () => {
    const guest = await runtime.signUp("guest@example.com");
    runtime.rows("member").push({
      id: "guest-member",
      organizationId,
      userId: guest.userId,
      role: "member",
      createdAt: new Date(),
    });
    expectOk(
      await runtime.post("/organization/leave", { organizationId }, guest),
    );
    expectRefused(
      await runtime.post("/organization/leave", { organizationId }, owner),
      "You cannot leave your personal organization.",
    );
  });
});

describe("a failed repair", () => {
  test("does not block sign-in, and is logged", async () => {
    const runtime = await createRuntime(ANSWERS);
    const user = await runtime.signUp("locked@example.com");
    loggedLines();
    Object.defineProperty(runtime.tables, "organization", {
      get() {
        throw new Error("organization table unreachable");
      },
    });
    const reply = await runtime.post("/sign-in/email", {
      email: "locked@example.com",
      password: PASSWORD,
    });
    const logged = loggedLines();
    runtime.cleanup();
    expect({ status: reply.status, userId: user.userId !== "" }).toEqual({
      status: 200,
      userId: true,
    });
    expect(logged).toContainEqual({
      level: "error",
      message: "personal organization repair failed",
    });
  });
});

describe("personalOrgProtection=false", () => {
  let runtime: Runtime;

  beforeAll(async () => {
    runtime = await createRuntime({ ...ANSWERS, personalOrgProtection: false });
  });

  afterAll(() => runtime.cleanup());

  test("an invitation into a personal organization goes through", async () => {
    const owner = await runtime.signUp("owner@example.com");
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === owner.userId);
    expectOk(
      await runtime.post(
        "/organization/invite-member",
        {
          email: "friend@example.com",
          role: "member",
          organizationId: personal?.id,
        },
        owner,
      ),
    );
  });
});
