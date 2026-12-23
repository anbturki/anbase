import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  type Ctx,
  createCtx,
  createLogger,
  readManifest,
  recordModule,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveOrganizations } from "../src/modules/auth/answers";
import { authTaskEnv } from "../src/modules/auth/task-env";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import emailModule from "../src/modules/email";
import { EXTERNAL_PACKAGE_RANGES } from "../src/modules/external-packages";
import sharedModule from "../src/modules/shared";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";
import { anbaseSpec } from "../src/versions";
import { AUTH_GENERATE, isAuthGenerate } from "./auth-cli-command";

const ORG_PATH = "apps/backend/src/lib/auth-organization.ts";
const GUARD_PATH = "apps/backend/src/lib/organization-guard.ts";
const AUTH_PATH = "apps/backend/src/lib/auth.ts";
const AUTH_EMAIL_PATH = "apps/backend/src/lib/auth-email.ts";
const CLIENT_PATH = "apps/client/src/lib/auth-client.ts";
const PORT_PATH = "apps/client/src/lib/auth-port.ts";
const SENT_LINKS_PATH = "packages/shared/sent-links/index.ts";
const INVITATION_PAGE_PATH = "apps/client/src/app/auth/invitation/page.tsx";
const INVITATION_ACTIONS_PATH =
  "apps/client/src/components/auth/invitation-actions.tsx";
const JOURNAL = "packages/db/drizzle/meta/_journal.json";
const SCHEMA_OUTPUT = "packages/db/src/schemas/auth.ts";
const LAYOUT = [
  'import "./globals.css";',
  "",
  "export default function RootLayout({ children }: { children: React.ReactNode }) {",
  "  return (",
  '    <html lang="en">',
  "      <body>{children}</body>",
  "    </html>",
  "  );",
  "}",
  "",
].join("\n");

const ON = { organizations: true } as const;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-orgs-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function snapshotTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else out[relative(root, full)] = readFileSync(full, "utf8");
    }
  };
  walk(root);
  return out;
}

async function renderCtx(root = dir): Promise<Ctx> {
  return createCtx({
    cwd: root,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: createLogger({ quiet: true }),
  });
}

interface Siblings {
  readonly proxy?: boolean;
  readonly email?: boolean;
}

async function applySiblings(ctx: Ctx, siblings: Siblings = {}): Promise<void> {
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  if (siblings.email) await emailModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await ctx.write("apps/client/src/app/layout.tsx", LAYOUT);
  const proxy = siblings.proxy ?? false;
  await clientModule.apply(ctx, { sameOriginApiProxy: proxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: proxy,
  });
}

async function applyAuth(
  answers: AuthAnswers,
  siblings: Siblings = {},
): Promise<Ctx> {
  const ctx = await renderCtx();
  await applySiblings(ctx, siblings);
  await authModule.apply(ctx, answers);
  recordModule(ctx.manifest, "auth", authModule.version, answers);
  return ctx;
}

function added(ctx: Ctx): string[] {
  return ctx.recorded
    .filter((command) => command.args[0] === "add")
    .map(
      (command) =>
        `${relative(dir, command.cwd)}: ${command.args.slice(1).join(" ")}`,
    );
}

describe("organization answers", () => {
  test("--answer validates roles, creatorRole and the numbers", () => {
    const modules = modulesByIds(["auth"]);
    expect(() => parseAnswers(["auth.roles=Owner,member"], modules)).toThrow(
      "comma-separated list of role names",
    );
    expect(() => parseAnswers(["auth.membershipLimit=0"], modules)).toThrow(
      "integer from 1 to 1000000",
    );
    expect(() =>
      parseAnswers(["auth.invitationExpiresInSeconds=60"], modules),
    ).toThrow("integer from 300 to 2592000");
    expect(() =>
      parseAnswers(['auth.organizationNounAr=has"quote'], modules),
    ).toThrow("control or bidi override characters");
    expect(() => parseAnswers(["auth.organizationNounAr="], modules)).toThrow(
      "control or bidi override characters",
    );
    expect(() =>
      parseAnswers(["auth.organizationNounAr=   "], modules),
    ).toThrow("not only whitespace");
    expect(() =>
      parseAnswers(["auth.organizationNounAr=has\\backslash"], modules),
    ).toThrow("control or bidi override characters");
    expect(() =>
      parseAnswers(["auth.organizationNounAr=has{brace}"], modules),
    ).toThrow("control or bidi override characters");
    expect(() =>
      parseAnswers([`auth.organizationNounAr=has‮override`], modules),
    ).toThrow("control or bidi override characters");
    expect(
      parseAnswers(
        ["auth.roles=editor,viewer", "auth.creatorRole=editor"],
        modules,
      ),
    ).toEqual({ auth: { roles: "editor,viewer", creatorRole: "editor" } });
  });

  test("defaults follow better-auth's own", () => {
    expect(resolveOrganizations({})).toBeNull();
    expect(resolveOrganizations(ON)).toEqual({
      roles: ["owner", "admin", "member"],
      creatorRole: "owner",
      permissionSets: ["owner", "admin", "member"],
      rolePermissions: new Map(),
      invitations: true,
      invitationExpiresInSeconds: 172_800,
      membershipLimit: 100,
      organizationLimit: 0,
      organizationNameMaxLength: 100,
      organizationNounAr: "مؤسسة",
      personalOrgOnSignUp: false,
      personalOrgProtection: true,
    });
  });

  test("creatorRole is the first role, the one better-auth protects", () => {
    expect(
      resolveOrganizations({ ...ON, roles: "lead,crew" })?.creatorRole,
    ).toBe("lead");
    expect(
      resolveOrganizations({ ...ON, roles: "lead,crew", creatorRole: "lead" })
        ?.creatorRole,
    ).toBe("lead");
    expect(() =>
      resolveOrganizations({ ...ON, roles: "lead,crew", creatorRole: "crew" }),
    ).toThrow(
      'creatorRole "crew" must be the first (highest) of roles (lead, crew); reorder roles instead.',
    );
  });

  test("a role named twice, or a manifest value of the wrong type, is refused", () => {
    expect(() => resolveOrganizations({ ...ON, roles: "a,b,a" })).toThrow(
      "roles name a more than once",
    );
    expect(() =>
      resolveOrganizations({
        ...ON,
        membershipLimit: "100" as unknown as number,
      }),
    ).toThrow("membershipLimit must be an integer from 1 to 1000000");
  });
});

describe("organizations off (the default)", () => {
  test("explicit defaults render exactly what no answers render", async () => {
    await applyAuth({}, { proxy: true });
    const before = snapshotTree(dir);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
    await applyAuth(
      { organizations: false, apiKeys: false, invitations: true },
      { proxy: true },
    );
    const after = snapshotTree(dir);
    delete before[".anbase/manifest.json"];
    delete after[".anbase/manifest.json"];
    expect(after).toEqual(before);
    expect(Object.keys(after)).not.toContain(ORG_PATH);
    expect(after[AUTH_PATH]).not.toContain("organization");
    expect(after[SENT_LINKS_PATH]).not.toContain("invitation");
  });

  test("better-auth is installed at the pinned range", async () => {
    const ctx = await applyAuth({});
    expect(added(ctx)).toContain(
      `apps/backend: @demo/db@workspace:* ${anbaseSpec("@anbase/env")} better-auth@^1.7.7 zod@${EXTERNAL_PACKAGE_RANGES.zod}`,
    );
    expect(added(ctx).join("\n")).not.toContain("@anbase/auth@");
  });
});

describe("organizations on", () => {
  test("auth.ts spreads the generated plugins, which carry the answers", async () => {
    const ctx = await applyAuth(ON);
    const config = await ctx.read(AUTH_PATH);
    expect(config).toContain(
      'import { organizationPlugins } from "./auth-organization";',
    );
    expect(config).toContain(
      "    ...organizationPlugins,\n    ...appAuth.plugins,\n  ],",
    );

    const org = await ctx.read(ORG_PATH);
    expect(org).toContain(
      'export const ORGANIZATION_ROLES = ["owner", "admin", "member"] as const;',
    );
    expect(org).toContain("export const CREATOR_ROLE = ORGANIZATION_ROLES[0];");
    expect(org).toContain(
      "export const ROLE_SEPARATOR = DEFAULT_MEMBERSHIP_GUARD.roleSeparator;",
    );
    expect(org).toContain(
      'import { DEFAULT_MEMBERSHIP_GUARD } from "@anbase/auth";',
    );
    expect(org).toContain('remove: "/organization/remove-member",');
    expect(org).toContain('cancel: "/organization/cancel-invitation",');
    expect(org).toContain("const MEMBERSHIP_LIMIT = 100;");
    expect(org).toContain("const INVITATION_EXPIRES_IN_SECONDS = 172800;");
    expect(org).toContain(
      "  owner: ownerAc,\n  admin: adminAc,\n  member: memberAc,\n",
    );
    expect(org).toContain(
      "beforeAddMember: async (data) => {\n      const result = await appHooks.beforeAddMember?.(data);\n      const { member } = data;\n      assertKnownRoles(rolesIn(checkedRole(result, member.role)));\n      return result;",
    );
    expect(org).toContain(
      "beforeUpdateMemberRole: async (data) => {\n      const result = await appHooks.beforeUpdateMemberRole?.(data);\n      const { newRole } = data;\n      assertKnownRoles(rolesIn(checkedRole(result, newRole)));\n      return result;",
    );
    expect(org).toContain(
      "assertKnownRoles(rolesIn(checkedRole(result, invitation.role)));",
    );
    expect(org).toContain('pageUrl("invitation", WEB_APP_URL)');
    expect(org).toContain("url.searchParams.set(link.query, invitationId);");
    expect(org).toContain(
      'import { pageUrl, SENT_LINKS } from "@demo/shared/sent-links";',
    );
    expect(org).toContain("requireEmailVerificationOnInvitation: true,");
    expect(org).toContain('invite: "/organization/invite-member",');
    expect(org).toContain('update: "/organization/update-member-role",');
    expect(org).toContain(
      'const ABOVE_OWN_ROLE = "You can\'t give a role above your own.";',
    );
    expect(org).toContain(
      "  organizationPlugin,\n  roleRankGuard,\n  ...organizationAuditPlugins,\n] as const;",
    );
    expect(org).toContain(
      'throw new Error("WEB_APP_URL must be set in production: invitation links point at it.");',
    );
    expect(org).toContain(
      "    sendInvitation(email, {\n      organizationName: organization.name,\n      inviterName: inviter.user.name,\n      role,\n      url: invitationUrl(id),\n    }),",
    );
    expect(org).not.toContain('"/api/');
    expect(org).not.toContain("personalOrganization");

    const guard = await ctx.read(GUARD_PATH);
    expect(guard).toContain(
      'import { createMembershipGuard } from "@anbase/auth";',
    );
    expect(guard).toContain("roles: ORGANIZATION_ROLES,");
    expect(guard).toContain("roleSeparator: ROLE_SEPARATOR,");
    expect(guard).toContain("model: MEMBER_MODEL,");

    expect(added(ctx)).toContain(`apps/backend: ${anbaseSpec("@anbase/auth")}`);
  });

  test("the client gets organizationClient and the port an organization group", async () => {
    const ctx = await applyAuth(ON);
    const client = await ctx.read(CLIENT_PATH);
    expect(client).toContain(
      'import { emailOTPClient, magicLinkClient, organizationClient } from "better-auth/client/plugins";',
    );
    expect(client).toContain(
      "plugins: [emailOTPClient(), magicLinkClient(), organizationClient(appAuthClient.organization), ...appAuthClient.plugins]",
    );
    const port = await ctx.read(PORT_PATH);
    expect(port).toContain(
      'import type { ActiveOrganizationState, AuthPort } from "@anbase/auth-ui";',
    );
    expect(port).toContain("useActive: useActiveOrganization,");
    expect(port).toContain("authClient.useActiveOrganization()");
    expect(port).toContain(
      "authClient.organization.acceptInvitation({ invitationId })",
    );
  });

  test("invitations publish a page on the web origin, in the sent-links table", async () => {
    const ctx = await applyAuth(ON);
    const table = await ctx.read(SENT_LINKS_PATH);
    expect(table).toContain(
      '  invitation: {\n    published: "/auth/invitation",\n    internal: null,\n    query: "id",\n  },',
    );
    expect(table).toContain(
      `// invitation is ${INVITATION_PAGE_PATH}, likewise.`,
    );
    expect(await ctx.read(INVITATION_PAGE_PATH)).toContain(
      "<InvitationActions invitationId={id} />",
    );
    const page = await ctx.read(INVITATION_PAGE_PATH);
    expect(page).toContain(
      'import { SENT_LINKS } from "@demo/shared/sent-links";',
    );
    expect(page).toContain("const query = SENT_LINKS.invitation.query;");
    expect(added(ctx)).toContain("apps/client: @demo/shared@workspace:*");
    const actions = await ctx.read(INVITATION_ACTIONS_PATH);
    expect(actions).toContain("useOrganizationPort()");
    expect(actions).toContain('<p role="alert" className={elements.error}>');
    expect(actions).toContain("<main className={elements.root}>");
    expect(actions).toContain("className={elements.primaryButton}");
    expect(actions).toContain("{messages.invitationAccept}");
    expect(actions).toContain(
      "<Link href={redirect.fallback} className={elements.link}>",
    );
    expect(actions).toContain("} finally {\n      setPending(false);");
    expect(await ctx.read(".env.example")).toContain(
      "WEB_APP_URL=http://localhost:3000",
    );
    // Without the proxy nothing forwards: only the table and the page.
    expect(await ctx.exists("apps/client/src/lib/sent-link-proxy.ts")).toBe(
      false,
    );
  });

  test("publishedPrefix moves the invitation page", async () => {
    const ctx = await applyAuth({ ...ON, publishedPrefix: "/account" });
    expect(
      await ctx.exists("apps/client/src/app/account/invitation/page.tsx"),
    ).toBe(true);
    expect(await ctx.read(SENT_LINKS_PATH)).toContain(
      'published: "/account/invitation"',
    );
  });

  test("custom roles map to better-auth's permission sets by rank", async () => {
    const ctx = await applyAuth({
      ...ON,
      roles: "lead,editor,reviewer,viewer",
      creatorRole: "lead",
      membershipLimit: 25,
      invitationExpiresInSeconds: 3600,
    });
    const org = await ctx.read(ORG_PATH);
    expect(org).toContain(
      'export const ORGANIZATION_ROLES = ["lead", "editor", "reviewer", "viewer"] as const;',
    );
    expect(org).toContain(
      "  lead: ownerAc,\n  editor: adminAc,\n  reviewer: adminAc,\n  viewer: memberAc,\n",
    );
    expect(org).toContain("const MEMBERSHIP_LIMIT = 25;");
    expect(org).toContain("const INVITATION_EXPIRES_IN_SECONDS = 3600;");
    expect(org).toContain(
      "import {\n  adminAc,\n  memberAc,\n  ownerAc,\n} from",
    );
  });

  test("invitations off: no page, no email, and creating one is refused", async () => {
    const ctx = await applyAuth({
      ...ON,
      invitations: false,
      methods: ["password"],
    });
    const org = await ctx.read(ORG_PATH);
    expect(org).toContain(
      'refuse("FORBIDDEN", "Invitations are turned off.");',
    );
    expect(org).not.toContain("sendInvitationEmail");
    expect(org).not.toContain("loadEnv");
    expect(await ctx.exists(INVITATION_PAGE_PATH)).toBe(false);
    expect(await ctx.exists(SENT_LINKS_PATH)).toBe(false);
    expect(await ctx.exists(AUTH_EMAIL_PATH)).toBe(false);
    expect(await ctx.read(".env.example")).not.toContain("WEB_APP_URL");
  });

  test("personalOrgOnSignUp adds the sign-up hook", async () => {
    const ctx = await applyAuth({ ...ON, personalOrgOnSignUp: true });
    const org = await ctx.read(ORG_PATH);
    expect(org).toContain(
      'import { APIError, type AuthContext, type BetterAuthPlugin, getCurrentAdapter, type User } from "better-auth";',
    );
    expect(org).toContain(
      "databaseHooks: {\n        user: {\n          create: {",
    );
    expect(org).toContain("role: CREATOR_ROLE,");
    expect(org).toContain(
      'name: (user: User) => withinNameLimit(user.name || (user.email.split("@")[0] ?? user.email)),',
    );
    expect(org).toContain("model: ORGANIZATION_MODEL,");
    expect(org).toContain(
      "  organizationPlugin,\n  roleRankGuard,\n  personalOrganization,\n  ...organizationAuditPlugins,\n] as const;",
    );
  });

  test("invitations email through auth-email even with password sign-in only", async () => {
    const ctx = await applyAuth({ ...ON, methods: ["password"] });
    const stub = await ctx.read(AUTH_EMAIL_PATH);
    expect(stub).toContain('transport: "none"');
    expect(stub).toContain("export async function deliverAuthEmail(");
    expect(await ctx.read(ORG_PATH)).toContain(
      'import { sendInvitation } from "./auth-invitation-email";',
    );
  });

  test("reverting the email module keeps the export the invitation imports", async () => {
    const ctx = await applyAuth(
      { ...ON, methods: ["password"] },
      { email: true },
    );
    await authModule.onSiblingReverted?.(ctx, {
      id: "email",
      version: emailModule.version,
      answers: {},
    });
    const stub = await ctx.read(AUTH_EMAIL_PATH);
    expect(stub).toContain('transport: "none"');
    expect(stub).toContain("export async function deliverAuthEmail(");
  });

  test("the email transport is wired in either apply order", async () => {
    const first = await applyAuth(
      { ...ON, methods: ["password"] },
      { email: true },
    );
    expect(await first.read(AUTH_EMAIL_PATH)).toContain(
      'import { email } from "./email";',
    );

    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
    const later = await applyAuth({ ...ON, methods: ["password"] });
    await emailModule.apply(later, {});
    await authModule.onSiblingApplied?.(later, {
      id: "email",
      version: emailModule.version,
      answers: {},
    });
    expect(await later.read(AUTH_EMAIL_PATH)).toContain(
      'import { email } from "./email";',
    );
  });

  test("turbo passes WEB_APP_URL to tests once invitations read it", async () => {
    const ctx = await applyAuth(ON);
    const webAppUrl = (answers: AuthAnswers) =>
      authTaskEnv(answers, ctx).find((v) => v.name === "WEB_APP_URL")?.tasks;
    expect(webAppUrl(ON)).toEqual(["test"]);
    expect(webAppUrl({})).toBeUndefined();
  });

  test("revert removes the organization files", async () => {
    const ctx = await applyAuth(ON);
    const warn = spyOn(ctx.log, "warn");
    await authModule.revert?.(ctx, ON);
    for (const path of [
      ORG_PATH,
      GUARD_PATH,
      INVITATION_PAGE_PATH,
      INVITATION_ACTIONS_PATH,
    ]) {
      expect(await ctx.exists(path)).toBe(false);
    }
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "auth: removed the organization and API key code; their tables and rows stay in the database until a migration drops them.",
    );
  });
});

interface Call {
  readonly cmd: string;
  readonly args: readonly string[];
}

const OK = { stdout: "", stderr: "", exitCode: 0 };

// Stands in for drizzle-kit 0.31's `db:generate [--custom] --name=<n>`
// (a journal entry and its file) and records every other command.
function fakeExec(root: string, calls: Call[]) {
  return async (cmd: string, args: readonly string[]) => {
    calls.push({ cmd, args });
    if (args[1] !== "db:generate") return OK;
    const path = join(root, JOURNAL);
    mkdirSync(join(root, "packages/db/drizzle/meta"), { recursive: true });
    const journal = existsSync(path)
      ? (JSON.parse(readFileSync(path, "utf8")) as { entries: object[] })
      : { entries: [] };
    const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
    const tag = `${String(journal.entries.length).padStart(4, "0")}_${name}`;
    journal.entries.push({ idx: journal.entries.length, tag });
    writeFileSync(path, JSON.stringify(journal));
    const body = args.includes("--custom")
      ? "-- Custom SQL migration file, put your code below! --"
      : 'CREATE TABLE "member" ();';
    writeFileSync(join(root, `packages/db/drizzle/${tag}.sql`), body);
    return OK;
  };
}

function tags(root = dir): string[] {
  const path = join(root, JOURNAL);
  if (!existsSync(path)) return [];
  const journal = JSON.parse(readFileSync(path, "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

async function diskCtx(calls: Call[]): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeExec(dir, calls);
  return ctx;
}

describe("the membership index migration", () => {
  test("on disk: the tables migration, then the unique (organization, user) index", async () => {
    const calls: Call[] = [];
    const ctx = await diskCtx(calls);
    await applySiblings(ctx);
    calls.length = 0;
    await authModule.apply(ctx, ON);

    expect(calls.map((call) => call.args.slice(0, 2).join(" "))).toContain(
      AUTH_GENERATE,
    );
    expect(tags()).toEqual([
      "0000_auth_organizations",
      "0001_auth_member_unique",
    ]);
    expect(
      readFileSync(
        join(dir, "packages/db/drizzle/0001_auth_member_unique.sql"),
        "utf8",
      ),
    ).toBe(
      '-- anbase auth: one membership per (organization, user)\nCREATE UNIQUE INDEX IF NOT EXISTS "member_organization_id_user_id_uidx" ON "member" ("organization_id", "user_id");\n',
    );

    await authModule.apply(ctx, ON);
    expect(tags()).toHaveLength(2);
  });

  test("off, or in a render, no migration is written", async () => {
    const calls: Call[] = [];
    const ctx = await diskCtx(calls);
    await applySiblings(ctx);
    await authModule.apply(ctx, {});
    expect(tags()).toEqual([]);

    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
    const rendered = await applyAuth(ON);
    expect(
      rendered.recorded.some((command) => command.args.includes("db:generate")),
    ).toBe(false);
  });
});

describe("anbase upgrade auth --answer auth.organizations=true", () => {
  beforeEach(() => {
    spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "error").mockImplementation(() => {});
    spyOn(console, "warn").mockImplementation(() => {});
  });

  async function initFull(calls: Call[]): Promise<void> {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "full",
      log: createLogger({ quiet: true }),
    });
    const drizzle = fakeExec(dir, calls);
    ctx.exec = async (cmd, args) => {
      if (args.some((arg) => arg.startsWith("create-next-app"))) {
        mkdirSync(join(dir, "apps/client/src/app"), { recursive: true });
        writeFileSync(
          join(dir, "apps/client/package.json"),
          '{ "name": "client" }\n',
        );
        writeFileSync(
          join(dir, "apps/client/next.config.ts"),
          "export default {};\n",
        );
        writeFileSync(
          join(dir, "apps/client/src/app/globals.css"),
          '@import "tailwindcss";\n',
        );
        writeFileSync(join(dir, "apps/client/src/app/layout.tsx"), LAYOUT);
      }
      return drizzle(cmd, args);
    };
    await run(ctx, modulesByIds(PRESETS.full.modules));
  }

  function upgrade(calls: Call[], answers: string[], apply: boolean) {
    const drizzle = fakeExec(dir, calls);
    return upgradeCommand({
      moduleIds: ["auth"],
      apply,
      adopt: [],
      keep: [],
      take: [],
      answers,
      assumeDefaults: false,
      cwd: dir,
      modules: listBuiltInModules(),
      format: async () => {},
      formatWritten: async () => {},
      exec: async (cmd, args) => {
        if (isAuthGenerate(args)) {
          writeFileSync(
            join(dir, SCHEMA_OUTPUT),
            "export const regenerated=1\n",
          );
        }
        return drizzle(cmd, args);
      },
    }).then(outcomeExit);
  }

  test("a dry run changes nothing; --apply writes the files, the schema and the index", async () => {
    const calls: Call[] = [];
    await initFull(calls);
    const before = snapshotTree(dir);

    expect(await upgrade(calls, ["auth.organizations=true"], false)).toBe(0);
    expect(snapshotTree(dir)).toEqual(before);

    calls.length = 0;
    expect(await upgrade(calls, ["auth.organizations=true"], true)).toBe(0);
    expect(readFileSync(join(dir, ORG_PATH), "utf8")).toContain(
      "ORGANIZATION_ROLES",
    );
    expect(readFileSync(join(dir, AUTH_PATH), "utf8")).toContain(
      "...organizationPlugins,",
    );
    expect(existsSync(join(dir, INVITATION_PAGE_PATH))).toBe(true);
    expect(calls.map((call) => call.args.slice(0, 2).join(" "))).toContain(
      AUTH_GENERATE,
    );
    expect(tags()).toEqual([
      "0000_auth_organizations",
      "0001_auth_member_unique",
    ]);
    expect(
      (await readManifest(dir))?.modules.auth?.answers?.organizations,
    ).toBe(true);
  });

  test("with no table beyond the core ones the upgrade hook does nothing", async () => {
    const calls: Call[] = [];
    await initFull(calls);
    calls.length = 0;
    expect(await upgrade(calls, ["auth.rateLimitStorage=memory"], true)).toBe(
      0,
    );
    expect(calls.some((call) => call.args.includes("generate"))).toBe(false);
    expect(tags()).toEqual([]);
  });

  test("the database rate limiter (the default) regenerates the schema for its table", async () => {
    const calls: Call[] = [];
    await initFull(calls);
    calls.length = 0;
    expect(await upgrade(calls, [], true)).toBe(0);
    const commands = calls.map((call) => call.args.join(" "));
    const generated = commands.findIndex((c) => c.startsWith(AUTH_GENERATE));
    const formatted = commands.lastIndexOf(
      "@biomejs/biome check --write --stdin-file-path=packages/db/src/schemas/auth.ts",
    );
    expect({
      generated: generated >= 0,
      formattedAfter: formatted > generated,
    }).toEqual({
      generated: true,
      formattedAfter: true,
    });
    expect(tags()).toEqual([]);
  });
});
