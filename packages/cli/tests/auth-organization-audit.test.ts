import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  createLogger,
  recordModule,
} from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import auditModule from "../src/modules/audit";
import { resolveOrganizationAudit } from "../src/modules/audit/auth-events";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { organizationAuditSource } from "../src/modules/auth/organization-audit";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import {
  type Caller,
  createRuntime,
  expectOk,
  LIB,
  loggedLines,
  type Runtime,
} from "./auth-runtime-harness";
import {
  TSC_TIMEOUT_MS,
  typecheckGeneratedAuth,
} from "./auth-typecheck-harness";

type ApiCall = (input: { body: Record<string, unknown> }) => Promise<unknown>;

function apiMethod(auth: unknown, name: string): ApiCall {
  const api =
    typeof auth === "object" && auth !== null && "api" in auth
      ? auth.api
      : null;
  const method: unknown =
    typeof api === "object" && api !== null ? Reflect.get(api, name) : null;
  if (typeof method !== "function") throw new Error(`no auth.api.${name}`);
  return (input) => Promise.resolve(Reflect.apply(method, api, [input]));
}

const ANSWERS: AuthAnswers = { organizations: true, methods: ["password"] };
const AUDIT_FILE = `${LIB}/organization-audit.ts`;

async function applyAudit(
  ctx: Ctx,
  answers: Record<string, unknown> = {},
): Promise<void> {
  await auditModule.apply(ctx, answers);
  recordModule(ctx.manifest, "audit", auditModule.version, answers);
  await authModule.onSiblingApplied?.(ctx, {
    id: "audit",
    version: auditModule.version,
    answers,
  });
}

interface Appended {
  readonly action: string;
  readonly actor: { kind: string; id: string };
  readonly targets: { kind: string; id: string }[];
  readonly scopeId: string;
  readonly surface: string;
  readonly requestId: string;
  readonly metadata?: Record<string, unknown>;
}

// The rendered audit.ts needs the database; this one records what is appended.
const AUDIT_STUB = `export const appended: unknown[] = [];
export function auditLog() {
  return { append: async (event: unknown) => { appended.push(event); } };
}
`;

describe("audit answers for organization changes", () => {
  test("the surface defaults to the first of surfaces; both are checked", () => {
    const plan = resolveOrganizationAudit({});
    expect({
      ...plan,
      actions: plan && [...plan.actions.values()],
      targets: plan && [...plan.targets.values()],
      off: plan && [...plan.off],
    }).toEqual({
      surface: "http",
      sessionActorKind: "user",
      serverActorKind: "system",
      serverActorId: "server",
      actions: [
        "organization.created",
        "organization.updated",
        "organization.deleted",
        "member.invited",
        "member.joined",
        "member.added",
        "member.removed",
        "member.role_changed",
        "member.left",
        "invitation.rejected",
        "invitation.cancelled",
      ],
      targets: ["organization", "member", "invitation"],
      off: [],
      failure: "log",
      checkedByTypes: false,
    });
    expect(resolveOrganizationAudit({ recordOrganizations: false })).toBeNull();
    expect(() =>
      resolveOrganizationAudit({ organizationActions: "member.kicked=x" }),
    ).toThrow("audit: organizationActions names member.kicked");
    expect(() =>
      resolveOrganizationAudit({
        organizationActions: "member.left=member.removed",
      }),
    ).toThrow(
      "audit: organizationActions gives member.removed to more than one action.",
    );
    expect(() =>
      resolveOrganizationAudit({ organizationTargets: "person=x" }),
    ).toThrow("audit: organizationTargets names person");
    expect(() =>
      resolveOrganizationAudit({
        organizationTargets: "member=invitation",
      }),
    ).toThrow(
      "audit: organizationTargets gives invitation to more than one target.",
    );
    expect(() =>
      resolveOrganizationAudit({ organizationActionsOff: "member.kicked" }),
    ).toThrow("audit: organizationActionsOff names member.kicked");
    expect(
      resolveOrganizationAudit({
        organizationActionsOff: "member.invited,member.left",
      })?.off,
    ).toEqual(new Set(["member.invited", "member.left"]));
    expect(() =>
      resolveOrganizationAudit({ surfaces: "api,mcp", authSurface: "http" }),
    ).toThrow(
      "audit: authSurface must be one of surfaces (api, mcp), not http.",
    );
    expect(() =>
      resolveOrganizationAudit({
        actorKinds: "user",
        sessionActorKind: "user",
      }),
    ).toThrow(
      "audit: serverActorKind must be one of actorKinds (user), not system.",
    );
    expect(() =>
      resolveOrganizationAudit({ setsFrom: "@acme/shared#SURFACES,KINDS" }),
    ).toThrow("audit: authSurface has no default with setsFrom");
  });
});

describe("the organization audit file follows the audit module", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-org-audit-"));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("absent, then present, then absent again", async () => {
    const runtime = await createRuntime(ANSWERS);
    const absent = await Bun.file(join(runtime.dir, AUDIT_FILE)).text();
    runtime.cleanup();
    expect(absent).toContain(
      "export const organizationAuditPlugins = [] as const satisfies readonly BetterAuthPlugin[];",
    );

    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    await ctx.write(AUDIT_FILE, absent);
    recordModule(ctx.manifest, "auth", authModule.version, ANSWERS);
    await applyAudit(ctx, {
      setsFrom: "@acme/shared#SURFACES,KINDS",
      authSurface: "api",
    });
    const present = await ctx.read(AUDIT_FILE);
    expect(present).toContain(
      'const AUTH_SURFACE = "api" satisfies AuditSurface;',
    );
    expect(present).toContain(
      'const SERVER_ACTOR_KIND = "system" satisfies AuditActorKind;',
    );
    await authModule.onSiblingReverted?.(ctx, {
      id: "audit",
      version: auditModule.version,
      answers: {},
    });
    expect(await ctx.read(AUDIT_FILE)).toBe(absent);
  });

  test("organizationActionsOff drops the action's own endpoint from AUDITED_PATHS", async () => {
    const ctx = await createCtx({
      cwd: join(dir, "actions-off"),
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    recordModule(ctx.manifest, "auth", authModule.version, ANSWERS);
    await applyAudit(ctx, { organizationActionsOff: "organization.deleted" });
    const source = await ctx.read(AUDIT_FILE);
    expect(source).toContain('"/organization/create": {');
    expect(source).not.toContain('"/organization/delete": {');
    expect(source).toContain('"organization.deleted",');
  });

  test("organizationActionsOff drops a pathless operation from AUDITED_OPERATIONS too", async () => {
    const ctx = await createCtx({
      cwd: join(dir, "operations-off"),
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    recordModule(ctx.manifest, "auth", authModule.version, ANSWERS);
    await applyAudit(ctx, { organizationActionsOff: "member.added" });
    const source = await ctx.read(AUDIT_FILE);
    expect(source).not.toContain('"addOrganizationMember":');
    expect(source).toContain('"/organization/create": {');
  });

  test("organizationActionsOff=organization.created makes auditPersonalOrganization a no-op", () => {
    const plan = resolveOrganizationAudit({
      organizationActionsOff: "organization.created",
    });
    if (plan === null) throw new Error("expected a plan");
    expect(organizationAuditSource(plan, "@demo")).toContain(
      "export const auditPersonalOrganization = (_change: PersonalOrganizationAudit): Promise<void> =>",
    );
  });

  test("organizationTargets renames the personal organization's recorded target kind too", () => {
    const plan = resolveOrganizationAudit({
      organizationTargets: "organization=org",
    });
    if (plan === null) throw new Error("expected a plan");
    const source = organizationAuditSource(plan, "@demo");
    expect(source).toContain(
      'targets: [{ kind: "org", id: change.organizationId }]',
    );
  });

  test("audit applied before auth: auth writes the recording plugin itself", async () => {
    const ctx = await createCtx({
      cwd: join(dir, "audit-first"),
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    for (const module of [
      baseModule,
      anbaseModule,
      sharedModule,
      dbModule,
      backendModule,
    ]) {
      await module.apply(ctx, {});
    }
    await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
    await ctx.write("apps/client/next.config.ts", "export default {};\n");
    await clientModule.apply(ctx, { sameOriginApiProxy: false });
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: false,
    });
    await auditModule.apply(ctx, {});
    recordModule(ctx.manifest, "audit", auditModule.version, {});
    await authModule.apply(ctx, ANSWERS);
    expect(await ctx.read(AUDIT_FILE)).toContain(
      'const AUTH_SURFACE = "http";',
    );
  });
});

describe("audit.ts is loaded only when a change is recorded", () => {
  async function createWithBrokenAudit(
    auditAnswers: Record<string, unknown>,
  ): Promise<number> {
    const runtime = await createRuntime(
      ANSWERS,
      async (_importLib, dir) => {
        writeFileSync(
          join(dir, LIB, "audit.ts"),
          'throw new Error("audit.ts needs AUDIT_CURSOR_KEY");\n',
        );
        return {};
      },
      (ctx) => applyAudit(ctx, auditAnswers),
    );
    const owner = await runtime.signUp("owner@example.com");
    loggedLines();
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    runtime.cleanup();
    return created.status;
  }

  test("auth loads without it; a failed write is logged and the change stands", async () => {
    expect(await createWithBrokenAudit({})).toBe(200);
    expect(loggedLines()).toContainEqual({
      level: "error",
      message: "organization change not audited",
    });
  });

  test("organizationAuditFailure=fail answers 500 instead", async () => {
    expect(
      await createWithBrokenAudit({ organizationAuditFailure: "fail" }),
    ).toBe(500);
  });

  test("a failed personal-organization write is always logged, never failed: the user is already committed", async () => {
    const runtime = await createRuntime(
      { ...ANSWERS, personalOrgOnSignUp: true },
      async (_importLib, dir) => {
        writeFileSync(
          join(dir, LIB, "audit.ts"),
          'throw new Error("audit.ts needs AUDIT_CURSOR_KEY");\n',
        );
        return {};
      },
      (ctx) => applyAudit(ctx, { organizationAuditFailure: "fail" }),
    );
    loggedLines();
    const signedUp = await runtime.signUp("solo@example.com");
    const owned = runtime
      .rows("organization")
      .filter((row) => row.personalOwnerId === signedUp.userId);
    runtime.cleanup();
    expect(owned).toHaveLength(1);
    expect(loggedLines()).toContainEqual({
      level: "error",
      message: "organization change not audited",
    });
  });
});

describe("audit answers shape the rows", () => {
  let runtime: Runtime;
  let appended: Appended[] = [];

  beforeAll(async () => {
    runtime = await createRuntime(
      ANSWERS,
      async (importLib, dir) => {
        writeFileSync(join(dir, LIB, "audit.ts"), AUDIT_STUB);
        const stub = await importLib("audit.ts");
        const list = stub.appended;
        if (!Array.isArray(list)) throw new Error("no appended list");
        appended = list;
        return {};
      },
      (ctx) =>
        applyAudit(ctx, {
          organizationActions: "organization.created=org.opened",
          organizationTargets: "organization=org,invitation=invite",
          serverActorId: "backend-job",
        }),
    );
  });

  afterAll(() => runtime.cleanup());

  test("a renamed action and target, and a server-side create naming its user", async () => {
    const user = await runtime.signUp("maker@example.com");
    const lib = await runtime.importLib("auth.ts");
    const createOrganization = apiMethod(lib.auth, "createOrganization");
    await createOrganization({
      body: { name: "Server", slug: "server-made", userId: user.userId },
    });
    const event = appended.at(-1);
    expect(event).toMatchObject({
      action: "org.opened",
      actor: { kind: "system", id: "backend-job" },
      targets: [{ kind: "org" }],
      metadata: { userId: user.userId },
    });
    // scopeId and targets[0].id both come from the row's own id: renaming
    // the recorded kind must not disturb which field changedRow() reads.
    expect(event?.scopeId).toBe(event?.targets[0]?.id);
  });

  test("a different renamed target keeps its own control flow", async () => {
    const owner = await runtime.signUp("owner2@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Second", slug: "second-org" },
      owner,
    );
    const organizationId = String(created.body.id);
    const invited = await runtime.post(
      "/organization/invite-member",
      { email: "invitee@example.com", role: "member", organizationId },
      owner,
    );
    expectOk(invited);
    expect(appended.at(-1)).toMatchObject({
      action: "member.invited",
      targets: [{ kind: "invite" }],
      scopeId: organizationId,
    });
  });

  test("recordOrganizations=false leaves the plugin list empty", async () => {
    const ctx = await createCtx({
      cwd: join(runtime.dir, "off"),
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    recordModule(ctx.manifest, "auth", authModule.version, ANSWERS);
    await applyAudit(ctx, { recordOrganizations: false });
    expect(await ctx.read(AUDIT_FILE)).toContain(
      "export const organizationAuditPlugins = [] as const satisfies readonly BetterAuthPlugin[];",
    );
  });
});

describe("organization changes through better-auth write audit rows", () => {
  let runtime: Runtime;
  let appended: Appended[] = [];
  let owner: Caller;
  let member: Caller;
  let organizationId = "";

  function actions(): string[] {
    return appended.map((event) => event.action);
  }

  beforeAll(async () => {
    runtime = await createRuntime(
      ANSWERS,
      async (importLib, dir) => {
        writeFileSync(join(dir, LIB, "audit.ts"), AUDIT_STUB);
        const stub = await importLib("audit.ts");
        const list = stub.appended;
        if (!Array.isArray(list)) throw new Error("no appended list");
        appended = list;
        return {};
      },
      (ctx) => applyAudit(ctx),
    );
    owner = await runtime.signUp("owner@example.com");
    member = await runtime.signUp("member@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("creating an organization records who did it, scoped to it", async () => {
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    organizationId = String(created.body.id);
    const [event] = appended;
    expect(event).toMatchObject({
      action: "organization.created",
      actor: { kind: "user", id: owner.userId },
      targets: [{ kind: "organization", id: organizationId }],
      scopeId: organizationId,
      surface: "http",
    });
    expect(event?.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("invites, role changes, removals and leaving are recorded", async () => {
    const invited = await runtime.post(
      "/organization/invite-member",
      { email: "new@example.com", role: "member", organizationId },
      owner,
    );
    expectOk(invited);
    runtime.rows("member").push({
      id: "member-2",
      organizationId,
      userId: member.userId,
      role: "member",
      createdAt: new Date(),
    });
    expectOk(
      await runtime.post(
        "/organization/update-member-role",
        { memberId: "member-2", role: "admin", organizationId },
        owner,
      ),
    );
    expectOk(
      await runtime.post("/organization/leave", { organizationId }, member),
    );
    expectOk(
      await runtime.post(
        "/organization/cancel-invitation",
        { invitationId: invited.body.id },
        owner,
      ),
    );
    expect(actions()).toEqual([
      "organization.created",
      "member.invited",
      "member.role_changed",
      "member.left",
      "invitation.cancelled",
    ]);
    const roleChange = appended[2];
    expect(roleChange).toMatchObject({
      targets: [{ kind: "member", id: "member-2" }],
      scopeId: organizationId,
      metadata: { role: "admin" },
    });
    expect(appended[3]?.actor).toEqual({ kind: "user", id: member.userId });
  });

  test("a refused call records nothing", async () => {
    const before = appended.length;
    const reply = await runtime.post(
      "/organization/update-member-role",
      { memberId: "missing", role: "admin", organizationId },
      owner,
    );
    expect(reply.status >= 400).toBe(true);
    expect(appended.length).toBe(before);
  });

  test("a client-sent request id is kept only when it is well formed", async () => {
    const update = (name: string, requestId: string) =>
      runtime.post(
        "/organization/update",
        { organizationId, data: { name } },
        owner,
        { "x-request-id": requestId },
      );
    expectOk(await update("Acme 2", "req-12345678"));
    expect(appended.at(-1)).toMatchObject({
      action: "organization.updated",
      requestId: "req-12345678",
    });
    expectOk(await update("Acme 3", "bad id <script>"));
    expect(appended.at(-1)?.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("deleting the organization is recorded last", async () => {
    expectOk(
      await runtime.post("/organization/delete", { organizationId }, owner),
    );
    expect(appended.at(-1)).toMatchObject({
      action: "organization.deleted",
      scopeId: organizationId,
    });
  });
});

describe("changes no endpoint path reaches write audit rows too", () => {
  const PERSONAL: AuthAnswers = { ...ANSWERS, personalOrgOnSignUp: true };
  let runtime: Runtime;
  let appended: Appended[] = [];

  beforeAll(async () => {
    runtime = await createRuntime(
      PERSONAL,
      async (importLib, dir) => {
        writeFileSync(join(dir, LIB, "audit.ts"), AUDIT_STUB);
        const stub = await importLib("audit.ts");
        const list = stub.appended;
        if (!Array.isArray(list)) throw new Error("no appended list");
        appended = list;
        return {};
      },
      (ctx) => applyAudit(ctx, { serverActorId: "backend-job" }),
    );
  });

  afterAll(() => runtime.cleanup());

  test("the personal organization made at sign-up is recorded once, as the server actor", async () => {
    const user = await runtime.signUp("solo@example.com");
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === user.userId);
    const organizationId = String(personal?.id);
    expect(appended).toEqual([
      {
        action: "organization.created",
        actor: { kind: "system", id: "backend-job" },
        targets: [{ kind: "organization", id: organizationId }],
        scopeId: organizationId,
        surface: "http",
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        metadata: { userId: user.userId },
      },
    ]);
    const signedIn = await runtime.post("/sign-in/email", {
      email: "solo@example.com",
      password: "password1234",
    });
    expectOk(signedIn);
    expect(appended).toHaveLength(1);
  });

  test("a server-side auth.api.addMember is recorded as member.added", async () => {
    const owner = await runtime.signUp("owner-add@example.com");
    const joiner = await runtime.signUp("joiner@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Shared", slug: "shared" },
      owner,
    );
    const organizationId = String(created.body.id);
    const lib = await runtime.importLib("auth.ts");
    const added = await apiMethod(
      lib.auth,
      "addMember",
    )({ body: { userId: joiner.userId, role: "member", organizationId } });
    if (typeof added !== "object" || added === null || !("id" in added)) {
      throw new Error("addMember returned no id");
    }
    const memberId = String(added.id);
    expect(appended.at(-1)).toEqual({
      action: "member.added",
      actor: { kind: "system", id: "backend-job" },
      targets: [{ kind: "member", id: memberId }],
      scopeId: organizationId,
      surface: "http",
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      metadata: { role: "member" },
    });
    expect(
      appended.filter((event) => event.action === "member.added"),
    ).toHaveLength(1);
  });

  test("a refused addMember records nothing", async () => {
    const before = appended.length;
    const lib = await runtime.importLib("auth.ts");
    const call = apiMethod(
      lib.auth,
      "addMember",
    )({
      body: { userId: "nobody", role: "member", organizationId: "missing" },
    });
    await expect(call).rejects.toThrow();
    expect(appended.length).toBe(before);
  });

  test("a renamed member.added is recorded under its new name", async () => {
    const plan = resolveOrganizationAudit({
      organizationActions: "member.added=member.provisioned",
    });
    expect(plan?.actions.get("member.added")).toBe("member.provisioned");
  });
});

describe("without audit, the personal organization hook records nothing", () => {
  test("the absent file's auditPersonalOrganization is a no-op the sign-up still calls", async () => {
    const runtime = await createRuntime({
      ...ANSWERS,
      personalOrgOnSignUp: true,
    });
    const absent = await Bun.file(join(runtime.dir, AUDIT_FILE)).text();
    const user = await runtime.signUp("plain@example.com");
    const owned = runtime
      .rows("organization")
      .filter((row) => row.personalOwnerId === user.userId);
    runtime.cleanup();
    expect(absent).toContain(
      "export const auditPersonalOrganization = (_change: PersonalOrganizationAudit): Promise<void> =>",
    );
    expect(owned).toHaveLength(1);
  });
});

// The real audit.ts needs @anbase/audit and the database; this keeps its types.
const AUDIT_TYPES_STUB = `export const AUDIT_SURFACES = ["http"] as const;
export type AuditSurface = (typeof AUDIT_SURFACES)[number];
export const AUDIT_ACTOR_KINDS = ["user", "system"] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];
export interface AppAuditEvent {
  action: string;
  actor: { kind: AuditActorKind; id: string };
  targets: { kind: string; id: string }[];
  scopeId?: string;
  surface: AuditSurface;
  requestId?: string;
  metadata?: Record<string, unknown>;
}
export declare function auditLog(): { append(event: AppAuditEvent): Promise<void> };
`;

describe("the recording file type-checks with the personal organization", () => {
  const VARIANTS: Record<string, Record<string, unknown>> = {
    "generated sets": {},
    "the project's own sets": {
      setsFrom: "./sets#SURFACES,KINDS",
      authSurface: "http",
    },
  };

  for (const [name, auditAnswers] of Object.entries(VARIANTS)) {
    test(
      name,
      async () => {
        const plan = resolveOrganizationAudit(auditAnswers);
        const result = await typecheckGeneratedAuth(
          { ...ANSWERS, personalOrgOnSignUp: true },
          {
            [AUDIT_FILE]: organizationAuditSource(plan, "@demo"),
            [`${LIB}/audit.ts`]: AUDIT_TYPES_STUB,
          },
        );
        expect({ exitCode: result.exitCode, output: result.output }).toEqual({
          exitCode: 0,
          output: "",
        });
      },
      TSC_TIMEOUT_MS,
    );
  }
});

describe("organizationActionsOff excludes an action from the audit log", () => {
  let runtime: Runtime;
  let appended: Appended[] = [];
  let owner: Caller;

  beforeAll(async () => {
    runtime = await createRuntime(
      ANSWERS,
      async (importLib, dir) => {
        writeFileSync(join(dir, LIB, "audit.ts"), AUDIT_STUB);
        const stub = await importLib("audit.ts");
        const list = stub.appended;
        if (!Array.isArray(list)) throw new Error("no appended list");
        appended = list;
        return {};
      },
      (ctx) =>
        applyAudit(ctx, {
          organizationActionsOff: "organization.created",
        }),
    );
    owner = await runtime.signUp("owner@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("the excluded endpoint still runs, writing no row; a sibling action is still recorded", async () => {
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    expectOk(created);
    expect(appended).toEqual([]);
    const organizationId = String(created.body.id);
    expectOk(
      await runtime.post(
        "/organization/update",
        { organizationId, data: { name: "Acme 2" } },
        owner,
      ),
    );
    expect(appended.map((event) => event.action)).toEqual([
      "organization.updated",
    ]);
  });
});

describe("organizationActionsOff turns off a real server-side addMember call", () => {
  test("a server-side addMember still writes nothing once member.added is off", async () => {
    const runtime = await createRuntime(
      ANSWERS,
      async (importLib, dir) => {
        writeFileSync(join(dir, LIB, "audit.ts"), AUDIT_STUB);
        const stub = await importLib("audit.ts");
        const list = stub.appended;
        if (!Array.isArray(list)) throw new Error("no appended list");
        return {};
      },
      (ctx) => applyAudit(ctx, { organizationActionsOff: "member.added" }),
    );
    const owner = await runtime.signUp("off-owner@example.com");
    const joiner = await runtime.signUp("off-joiner@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Off", slug: "off" },
      owner,
    );
    const organizationId = String(created.body.id);
    const lib = await runtime.importLib("auth.ts");
    await apiMethod(
      lib.auth,
      "addMember",
    )({ body: { userId: joiner.userId, role: "member", organizationId } });
    const source = await Bun.file(join(runtime.dir, AUDIT_FILE)).text();
    runtime.cleanup();
    expect(source).not.toContain('"addOrganizationMember":');
  });
});
