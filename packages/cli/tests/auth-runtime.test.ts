import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  type Reply,
  type Runtime,
  type Table,
} from "./auth-runtime-harness";

const ANSWERS: AuthAnswers = {
  organizations: true,
  roles: "owner,admin,editor,member",
  apiKeys: true,
  apiKeyScopes: "projects:read,projects:write",
  apiKeyDefaultScopes: "projects:read",
  methods: ["password"],
};

let runtime: Runtime;

beforeAll(async () => {
  runtime = await createRuntime(ANSWERS);
});

afterAll(() => {
  runtime.cleanup();
});

function post(path: string, body: object, caller?: Caller): Promise<Reply> {
  return runtime.post(path, body, caller);
}

function signUp(email: string): Promise<Caller> {
  return runtime.signUp(email);
}

function rows(model: string): Table {
  return runtime.rows(model);
}

describe("the rendered organization plugin", () => {
  let organizationId = "";
  const callers = new Map<string, Caller>();

  function c(role: string): Caller {
    const caller = callers.get(role);
    if (!caller) throw new Error(`no caller ${role}`);
    return caller;
  }

  function memberRow(caller: Caller): Record<string, unknown> {
    const row = rows("member").find(
      (m) => m.organizationId === organizationId && m.userId === caller.userId,
    );
    if (!row) throw new Error("no member row");
    return row;
  }

  function memberId(caller: Caller): string {
    return String(memberRow(caller).id);
  }

  function roleChange(
    caller: Caller,
    target: Caller,
    role: string | string[],
    org: string = organizationId,
  ): Promise<Reply> {
    return post(
      "/organization/update-member-role",
      { memberId: memberId(target), role, organizationId: org },
      caller,
    );
  }

  function invite(
    caller: Caller,
    email: string,
    role: string,
    org: string = organizationId,
  ) {
    return post(
      "/organization/invite-member",
      { email, role, organizationId: org },
      caller,
    );
  }

  const SEEDED_ROLES = ["admin", "editor", "member"] as const;

  // Seeded rows, since better-auth's addMember is server-only; reseeded before
  // every test so one failure cannot change the next test's starting point.
  function seedMembers(): void {
    const seeded = new Set(SEEDED_ROLES.map((role) => c(role).userId));
    const kept = rows("member").filter(
      (m) =>
        !(m.organizationId === organizationId && seeded.has(String(m.userId))),
    );
    rows("member").splice(0, rows("member").length, ...kept);
    for (const role of SEEDED_ROLES) {
      rows("member").push({
        id: `member-${role}`,
        organizationId,
        userId: c(role).userId,
        role,
        createdAt: new Date(),
      });
    }
    rows("invitation").splice(0, rows("invitation").length);
  }

  beforeEach(() => {
    if (organizationId !== "") seedMembers();
  });

  function invitationRow(email: string): Record<string, unknown> | undefined {
    return rows("invitation").find((row) => row.email === email);
  }

  beforeAll(async () => {
    for (const role of [
      "owner",
      "admin",
      "editor",
      "member",
      "outsider",
      "spare",
    ]) {
      callers.set(role, await signUp(`${role}@example.com`));
    }
    const created = await post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      c("owner"),
    );
    organizationId = String(created.body.id);
    seedMembers();
    // The editor's session has the organization active, so an empty
    // organizationId falls back to it inside better-auth.
    expectOk(
      await post("/organization/set-active", { organizationId }, c("editor")),
    );
  });

  test("an editor cannot promote itself", async () => {
    expectRefused(
      await roleChange(c("editor"), c("editor"), "admin"),
      "You can't give a role above your own.",
    );
    expect(memberRow(c("editor")).role).toBe("editor");
  });

  test("an empty organizationId falls back to the active one and is still checked", async () => {
    expectRefused(
      await roleChange(c("editor"), c("editor"), "admin", ""),
      "You can't give a role above your own.",
    );
    expectRefused(
      await invite(c("editor"), "x@example.com", "admin", ""),
      "You can't give a role above your own.",
    );
    expect(memberRow(c("editor")).role).toBe("editor");
  });

  test("comma-joined and array roles are ranked by their highest", async () => {
    expectRefused(
      await roleChange(c("editor"), c("member"), "member,admin"),
      "You can't give a role above your own.",
    );
    expectRefused(
      await roleChange(c("editor"), c("member"), ["member", "admin"]),
      "You can't give a role above your own.",
    );
  });

  test("an editor cannot invite above its own rank", async () => {
    expectRefused(
      await invite(c("editor"), "y@example.com", "admin"),
      "You can't give a role above your own.",
    );
  });

  test("an editor cannot change or remove a member ranked above it", async () => {
    expectRefused(
      await roleChange(c("editor"), c("admin"), "member"),
      "You can't change a member ranked above you.",
    );
    expectRefused(
      await post(
        "/organization/remove-member",
        { memberIdOrEmail: memberId(c("admin")), organizationId },
        c("editor"),
      ),
      "You can't change a member ranked above you.",
    );
    expectRefused(
      await post(
        "/organization/remove-member",
        { memberIdOrEmail: "ADMIN@example.com", organizationId },
        c("editor"),
      ),
      "You can't change a member ranked above you.",
    );
    expect(memberRow(c("admin")).role).toBe("admin");
  });

  test("a decoy memberId does not hide the member remove-member removes", async () => {
    expectRefused(
      await post(
        "/organization/remove-member",
        {
          memberId: memberId(c("member")),
          memberIdOrEmail: memberId(c("admin")),
          organizationId,
        },
        c("editor"),
      ),
      "You can't change a member ranked above you.",
    );
    expect(memberRow(c("admin")).role).toBe("admin");
  });

  test("an editor cannot cancel an invitation to a role above its own", async () => {
    const invited = await invite(c("owner"), "boss@example.com", "admin");
    expectOk(invited);
    expectRefused(
      await post(
        "/organization/cancel-invitation",
        { invitationId: invited.body.id },
        c("editor"),
      ),
      "You can't cancel an invitation to a role above your own.",
    );
    expect(invitationRow("boss@example.com")?.status).toBe("pending");
    const own = await invite(c("editor"), "crew@example.com", "member");
    expectOk(
      await post(
        "/organization/cancel-invitation",
        { invitationId: own.body.id },
        c("editor"),
      ),
    );
  });

  test("the default invitation email keeps its English wording", async () => {
    expectOk(await invite(c("owner"), "guest@example.com", "member"));
    const mail = await runtime.importLib("auth-email.ts");
    const sent: unknown = mail.sent;
    const last: unknown = Array.isArray(sent) ? sent.at(-1) : undefined;
    const id = String(invitationRow("guest@example.com")?.id);
    expect({
      kind: Reflect.get(Object(last), "kind"),
      subject: Reflect.get(Object(last), "subject"),
      text: Reflect.get(Object(last), "text"),
      preheader: String(Reflect.get(Object(last), "html")).includes(
        "owner invited you to join Acme as member.",
      ),
    }).toEqual({
      kind: "invitation",
      subject: "You're invited to join an organization",
      text: `You're invited to join Acme.\n\nOpen the invitation: http://localhost:3000/auth/invitation?id=${id}\n`,
      preheader: true,
    });
  });

  // better-auth catches and logs a failed sendInvitationEmail
  // (context/create-context.mjs runInBackgroundOrAwait), so a name the email
  // refuses is refused when the organization is made instead.
  test("an organization name over 100 characters is refused, so no invitation goes out unmailed", async () => {
    const long = await post(
      "/organization/create",
      { name: "n".repeat(101), slug: "long-name" },
      c("owner"),
    );
    expect({ status: long.status, code: long.body.code }).toEqual({
      status: 400,
      code: "ORGANIZATION_NAME_TOO_LONG",
    });
  });

  test("resending an invitation ranks the invitation's stored role", async () => {
    expectOk(await invite(c("owner"), "vip@example.com", "admin"));
    const expiresAt = invitationRow("vip@example.com")?.expiresAt;
    expectRefused(
      await post(
        "/organization/invite-member",
        {
          email: "vip@example.com",
          role: "member",
          organizationId,
          resend: true,
        },
        c("editor"),
      ),
      "You can't give a role above your own.",
    );
    expect(invitationRow("vip@example.com")?.expiresAt).toEqual(expiresAt);
    expectOk(
      await post(
        "/organization/invite-member",
        {
          email: "vip@example.com",
          role: "admin",
          organizationId,
          resend: true,
        },
        c("owner"),
      ),
    );
  });

  test("a call whose organization cannot be resolved is refused", async () => {
    expectRefused(
      await roleChange(c("spare"), c("member"), "member", ""),
      "No organization to check your role in.",
    );
  });

  test("a caller who is not a member is refused", async () => {
    expectRefused(
      await roleChange(c("outsider"), c("member"), "member"),
      "You are not a member of this organization.",
    );
  });

  test("an unknown role is refused, better-auth's own names included", async () => {
    expectRefused(
      await roleChange(c("editor"), c("member"), "bogus"),
      "Unknown organization role: bogus.",
    );
    expectRefused(
      await invite(c("owner"), "z@example.com", "member,auditor"),
      "Unknown organization role: auditor.",
    );
  });

  test("changes at or below the caller's rank go through; equal rank is allowed", async () => {
    expectOk(await roleChange(c("editor"), c("member"), "editor"));
    expect(memberRow(c("member")).role).toBe("editor");
    expectOk(await roleChange(c("admin"), c("member"), "admin"));
    expect(memberRow(c("member")).role).toBe("admin");
    expectOk(await roleChange(c("admin"), c("member"), "member"));
    expect(memberRow(c("member")).role).toBe("member");
  });
});

describe("the rendered API key plugin", () => {
  let caller: Caller;

  beforeAll(async () => {
    caller = await signUp("keys@example.com");
  });

  test("a browser-made key carries only the default scopes and the format", async () => {
    const created = await post("/api-key/create", {}, caller);
    expect(runtime.format?.isWellFormed(String(created.body.key))).toBe(true);
    expect(created.body.permissions).toEqual({ scope: ["projects:read"] });
  });

  test("a caller-chosen prefix is refused", async () => {
    expectRefused(
      await post("/api-key/create", { prefix: "evil_" }, caller),
      "An API key's prefix is fixed.",
    );
  });

  test("an update may not remove the expiry", async () => {
    const created = await post("/api-key/create", {}, caller);
    expectRefused(
      await post(
        "/api-key/update",
        { keyId: created.body.id, expiresIn: null },
        caller,
      ),
      "An API key must keep an expiry.",
    );
  });

  test("a scope outside apiKeyScopes is refused", async () => {
    expectRefused(
      await post(
        "/api-key/create",
        { permissions: { scope: ["admin"] } },
        caller,
      ),
      'Unknown API key scope in "scope".',
    );
  });
});
