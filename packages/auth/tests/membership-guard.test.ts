import { describe, expect, test } from "bun:test";
import { ForbiddenError, NotFoundError } from "@anbase/errors";
import { createMembershipGuard, type MembershipQuery } from "../src/index";

const ROLES = ["owner", "admin", "member"] as const;

function guardWith(stored: Record<string, string>) {
  const queries: MembershipQuery[] = [];
  const guard = createMembershipGuard({
    roles: ROLES,
    lookup: {
      async findRole(query) {
        queries.push(query);
        return stored[query.userId] ?? null;
      },
    },
  });
  return { guard, queries };
}

const org = "org_1";

describe("createMembershipGuard", () => {
  test("a non-member gets NotFound, never Forbidden", async () => {
    const { guard } = guardWith({});
    const denied = guard.require({ organizationId: org, userId: "u" });
    await expect(denied).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      guard.require({ organizationId: org, userId: "u", minimumRole: "owner" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  test("a member below the minimum role gets Forbidden", async () => {
    const { guard } = guardWith({ u: "member" });
    await expect(
      guard.require({ organizationId: org, userId: "u", minimumRole: "admin" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("a member at or above the minimum role passes with its role", async () => {
    const { guard } = guardWith({ a: "admin", o: "owner" });
    expect(
      await guard.require({
        organizationId: org,
        userId: "a",
        minimumRole: "admin",
      }),
    ).toEqual({ organizationId: org, userId: "a", role: "admin" });
    expect(
      (
        await guard.require({
          organizationId: org,
          userId: "o",
          minimumRole: "admin",
        })
      ).role,
    ).toBe("owner");
  });

  test("no minimum role admits any member with a known role", async () => {
    const { guard } = guardWith({ m: "member" });
    expect(
      (await guard.require({ organizationId: org, userId: "m" })).role,
    ).toBe("member");
  });

  test("several stored roles rank by the highest known one", async () => {
    const { guard } = guardWith({ u: "member, admin,auditor" });
    expect(
      (
        await guard.require({
          organizationId: org,
          userId: "u",
          minimumRole: "admin",
        })
      ).role,
    ).toBe("admin");
  });

  test("a member whose roles are all unknown is Forbidden", async () => {
    const { guard } = guardWith({ u: "auditor" });
    await expect(
      guard.require({ organizationId: org, userId: "u" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("the lookup runs on every call", async () => {
    const { guard, queries } = guardWith({ u: "member" });
    await guard.require({ organizationId: org, userId: "u" });
    await guard.require({ organizationId: org, userId: "u" });
    expect(queries).toEqual([
      { organizationId: org, userId: "u" },
      { organizationId: org, userId: "u" },
    ]);
  });

  test("the role order comes from the roles array", async () => {
    const guard = createMembershipGuard({
      roles: ["editor", "viewer"],
      lookup: { findRole: async () => "viewer" },
    });
    await expect(
      guard.require({
        organizationId: org,
        userId: "u",
        minimumRole: "editor",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("a custom separator splits stored roles", async () => {
    const guard = createMembershipGuard({
      roles: ROLES,
      roleSeparator: "|",
      lookup: { findRole: async () => "member|owner" },
    });
    expect(
      (await guard.require({ organizationId: org, userId: "u" })).role,
    ).toBe("owner");
  });

  test("errors replaces either error, keeping the other default", async () => {
    class Gone extends Error {}
    const guard = createMembershipGuard({
      roles: ROLES,
      errors: { notFound: () => new Gone() },
      lookup: {
        findRole: async ({ userId }) => (userId === "m" ? "member" : null),
      },
    });
    await expect(
      guard.require({ organizationId: org, userId: "x" }),
    ).rejects.toBeInstanceOf(Gone);
    await expect(
      guard.require({ organizationId: org, userId: "m", minimumRole: "owner" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("rejects empty or repeated roles and an unknown minimum role", async () => {
    const lookup = { findRole: async () => "member" };
    expect(() => createMembershipGuard({ roles: [], lookup })).toThrow(
      "at least one role",
    );
    expect(() =>
      createMembershipGuard({ roles: ["a", "b", "a"], lookup }),
    ).toThrow("repeat a");
    const guard = createMembershipGuard<string>({ roles: ["member"], lookup });
    await expect(
      guard.require({ organizationId: org, userId: "u", minimumRole: "boss" }),
    ).rejects.toThrow('minimumRole "boss"');
  });
});
