import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BetterAuthPlugin } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { renderAuth } from "./auth-mcp-render";
import {
  type Caller,
  createRuntime,
  type ExtraOptions,
  expectOk,
  expectRefused,
  LIB,
  ORIGIN,
  type Runtime,
} from "./auth-runtime-harness";

const SIGN_UP = "apps/backend/src/lib/auth-sign-up.ts";
const TRUST = "apps/backend/src/lib/auth-server-trust.ts";
const ADMIN = "apps/backend/src/lib/auth-admin.ts";
const ADMIN_GUARD = "apps/backend/src/lib/admin-guard.ts";
const MAKE_ADMIN = "apps/backend/src/scripts/make-admin.ts";
const AUTH = "apps/backend/src/lib/auth.ts";
const CLIENT = "apps/client/src/lib/auth-client.ts";
const BACKEND_PKG = "apps/backend/package.json";
const CLOSED = "Sign-up is closed.";
const INVITE_ONLY = "Sign-up is by invitation only.";
const DAY_MS = 86_400_000;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-sign-up-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("auth.signUp and auth.admin, generated", () => {
  test("open (the default) writes no policy and no admin code, only the trust helper", async () => {
    const ctx = await renderAuth(dir, {});
    expect(await ctx.exists(SIGN_UP)).toBe(false);
    expect(await ctx.exists(ADMIN)).toBe(false);
    expect(await ctx.read(TRUST)).toContain(
      "export function asTrustedServer<T>(work: () => Promise<T>): Promise<T> {",
    );
    const auth = await ctx.read(AUTH);
    expect(auth).not.toContain("signUpPlugins");
    expect(auth).not.toContain("adminPlugins");
  });

  test("closed refuses whatever it cannot positively allow, and mails no code to a stranger", async () => {
    const ctx = await renderAuth(dir, { signUp: "closed" });
    const policy = await ctx.read(SIGN_UP);
    expect(policy).toContain('  code: "SIGN_UP_CLOSED",\n');
    expect(policy).toContain(
      "              if (isTrustedServer()) return;\n              if (await adminCreatesUser(context)) return;\n              throw new APIError",
    );
    expect(policy).not.toContain("mayJoin");
    expect(policy).toContain(
      "      emailAndPassword: { enabled: true, disableSignUp: true },\n",
    );
    expect(await ctx.read(AUTH)).toContain(
      "    ...signUpPlugins,\n    ...appAuth.plugins,\n  ],",
    );
    expect(await ctx.read(AUTH)).toContain("      disableSignUp: true,\n");
  });

  test("invite turns off self-service password sign-up; without password there is nothing to turn off", async () => {
    const ctx = await renderAuth(dir, {
      signUp: "invite",
      organizations: true,
    });
    expect(await ctx.read(SIGN_UP)).toContain(
      "      emailAndPassword: { enabled: true, disableSignUp: true },\n",
    );
    const other = mkdtempSync(join(tmpdir(), "anbase-auth-sign-up-"));
    try {
      const codes = await renderAuth(other, {
        signUp: "invite",
        methods: ["emailCode", "emailLink"],
      });
      const policy = await codes.read(SIGN_UP);
      expect(policy).not.toContain("emailAndPassword");
      expect(policy).toContain(
        "export const signUpPlugins = [signUpPolicy] as const;",
      );
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  test("invite with password as the only method is refused before anything is written", async () => {
    await expect(
      renderAuth(dir, { signUp: "invite", methods: ["password"] }),
    ).rejects.toThrow(
      "auth: signUp=invite turns off self-service password sign-up, and methods has no email code, email link or Google sign-in",
    );
    expect(await Bun.file(join(dir, AUTH)).exists()).toBe(false);
  });

  test("closed with password as the only method is allowed: admins create the users", async () => {
    const ctx = await renderAuth(dir, {
      signUp: "closed",
      methods: ["password"],
      admin: true,
    });
    expect(await ctx.read(SIGN_UP)).toContain('code: "SIGN_UP_CLOSED"');
  });

  test("switching the policy rewrites the file, and open retires it once auth.ts stops spreading it", async () => {
    const ctx = await renderAuth(dir, { signUp: "invite" });
    await authModule.apply(ctx, { signUp: "closed" });
    expect(await ctx.read(SIGN_UP)).toContain('code: "SIGN_UP_CLOSED"');
    await authModule.apply(ctx, {});
    expect(await ctx.exists(SIGN_UP)).toBe(true);
    const auth = (await ctx.read(AUTH))
      .split("\n")
      .filter(
        (line) =>
          !line.includes("signUpPlugins") && !line.includes('"emailVerify"'),
      )
      .join("\n");
    writeFileSync(join(dir, AUTH), auth);
    await authModule.apply(ctx, {});
    expect(await ctx.exists(SIGN_UP)).toBe(false);
  });

  test("admin adds the plugin on both sides, a guard and the make-admin script", async () => {
    const ctx = await renderAuth(dir, { admin: true });
    expect(await ctx.read(ADMIN)).toContain(
      "  admin({ adminRoles: [ADMIN_ROLE], defaultRole: DEFAULT_USER_ROLE }),\n] as const;",
    );
    expect(await ctx.read(ADMIN_GUARD)).toContain(
      "export async function adminGuard(headers: Headers): Promise<AdminCaller> {",
    );
    expect(await ctx.read(MAKE_ADMIN)).toContain(
      "await makeAdmin({ email, password });",
    );
    expect(await ctx.read("apps/backend/src/lib/admin-promotion.ts")).toContain(
      "await asTrustedServer(async () => {",
    );
    expect(JSON.parse(await ctx.read(BACKEND_PKG)).scripts).toMatchObject({
      "auth:make-admin": "bun --env-file=../../.env src/scripts/make-admin.ts",
    });
    expect(await ctx.read(AUTH)).toContain(
      "    ...adminPlugins,\n    ...appAuth.plugins,\n  ],",
    );
    expect(await ctx.read(CLIENT)).toContain(
      "adminClient(appAuthClient.admin), ...appAuthClient.plugins]",
    );
  });

  test("an unknown policy is refused before anything is written", async () => {
    const answers: AuthAnswers = { signUp: "nobody" as never };
    await expect(renderAuth(dir, answers)).rejects.toThrow(
      "auth: signUp must be one of open, invite, closed, not nobody.",
    );
    expect(await Bun.file(join(dir, AUTH)).exists()).toBe(false);
  });

  test("revert removes the policy, the trust helper, the admin code and the script", async () => {
    const answers = { signUp: "closed", admin: true } as const;
    const ctx = await renderAuth(dir, answers);
    await authModule.revert?.(ctx, answers);
    for (const path of [SIGN_UP, TRUST, ADMIN, ADMIN_GUARD, MAKE_ADMIN]) {
      expect(await ctx.exists(path)).toBe(false);
    }
  });
});

interface Sent {
  email: string;
  otp: string;
}

function pluginsOf(value: unknown): BetterAuthPlugin[] {
  if (!Array.isArray(value)) throw new Error("not a plugin list");
  return value;
}

function signUpPluginsOf(value: unknown): BetterAuthPlugin[] {
  if (typeof value !== "function") return pluginsOf(value);
  return pluginsOf(value((url: string) => url));
}

// The generated policy and admin plugins, plus an emailOTP whose codes the
// test reads, so a code sign-in for a new address can be tried too.
function withPolicy(sent: Sent[], extension?: string): ExtraOptions {
  return async (importLib, root) => {
    if (extension !== undefined) {
      writeFileSync(join(root, LIB, "auth-app.ts"), extension);
    }
    const signUp = await importLib("auth-sign-up.ts");
    const admin = await importLib("auth-admin.ts").catch(() => ({}));
    const otp = emailOTP({
      sendVerificationOTP: async ({ email, otp: code }) => {
        sent.push({ email, otp: code });
      },
    });
    return {
      plugins: [
        ...signUpPluginsOf(signUp.signUpPlugins),
        ...pluginsOf(Reflect.get(admin, "adminPlugins") ?? []),
        otp,
      ],
    };
  };
}

async function codeSignIn(runtime: Runtime, sent: Sent[], email: string) {
  expectOk(
    await runtime.post("/email-otp/send-verification-otp", {
      email,
      type: "sign-in",
    }),
  );
  const lower = email.toLowerCase();
  const otp = lastOtp(sent, lower);
  return runtime.post("/sign-in/email-otp", { email, otp });
}

function passwordSignUp(runtime: Runtime, email: string) {
  return runtime.handle(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email, password: "password1234", name: "S" }),
    }),
  );
}

// better-auth's own refusal once emailAndPassword.disableSignUp is set
// (api/routes/sign-up.mjs).
async function passwordSignUpOff(response: Response): Promise<void> {
  const body = await response.json();
  expect({ status: response.status, code: body.code }).toEqual({
    status: 400,
    code: "EMAIL_PASSWORD_SIGN_UP_DISABLED",
  });
}

const SEED_SOURCE = { method: "seed" } as const;

function lastOtp(sent: readonly Sent[], email: string): string {
  return (
    [...sent].reverse().find((message) => message.email === email)?.otp ?? ""
  );
}

function newUser(email: string) {
  return { email, name: "Seed", emailVerified: false };
}

async function createOutsideEndpoint(runtime: Runtime, email: string) {
  const context = await runtime.context();
  return context.internalAdapter.createUser(newUser(email), SEED_SOURCE);
}

async function createAsTrustedServer(runtime: Runtime, email: string) {
  const trust = await runtime.importLib("auth-server-trust.ts");
  const run = trust.asTrustedServer;
  if (typeof run !== "function") throw new Error("no asTrustedServer");
  return run(() => createOutsideEndpoint(runtime, email));
}

describe("auth.signUp=closed at runtime", () => {
  let runtime: Runtime;
  const sent: Sent[] = [];

  beforeEach(async () => {
    runtime = await createRuntime({ signUp: "closed" }, withPolicy(sent));
  });

  afterEach(() => {
    runtime.cleanup();
  });

  test("a password sign-up and a first code sign-in are both refused", async () => {
    await passwordSignUpOff(await passwordSignUp(runtime, "a@example.com"));
    expectRefused(await codeSignIn(runtime, sent, "b@example.com"), CLOSED);
    expect(runtime.rows("user")).toEqual([]);
  });

  test("a user created outside any endpoint is refused unless the code runs as trusted server code", async () => {
    await expect(
      createOutsideEndpoint(runtime, "seed@example.com"),
    ).rejects.toThrow(CLOSED);
    await createAsTrustedServer(runtime, "seed@example.com");
    expect(runtime.rows("user").map((user) => user.email)).toEqual([
      "seed@example.com",
    ]);
  });
});

const ALLOW_BOSS = `import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  allowSignUp: async (email) => email === "boss@example.com",
} satisfies AuthExtension;
`;

describe("auth.signUp=invite at runtime", () => {
  let runtime: Runtime;
  const sent: Sent[] = [];

  beforeEach(async () => {
    runtime = await createRuntime(
      { signUp: "invite", organizations: true, admin: true },
      withPolicy(sent, ALLOW_BOSS),
    );
  });

  afterEach(() => {
    runtime.cleanup();
  });

  function invite(email: string, status: string, expiresInMs: number): void {
    runtime.rows("invitation").push({
      id: `inv-${email}`,
      organizationId: "org-1",
      email,
      role: "member",
      status,
      inviterId: "someone",
      expiresAt: new Date(Date.now() + expiresInMs),
      createdAt: new Date(),
    });
  }

  async function signedInBoss(): Promise<Caller> {
    const email = "boss@example.com";
    expectOk(
      await runtime.post("/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      }),
    );
    const otp = lastOtp(sent, email);
    const response = await runtime.handle(
      new Request(`${ORIGIN}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ email, otp }),
      }),
    );
    const cookie =
      (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const user = runtime.rows("user").find((row) => row.email === email);
    return { userId: String(user?.id), cookie };
  }

  test("a stranger is refused, by password, by code and outside any endpoint", async () => {
    await passwordSignUpOff(await passwordSignUp(runtime, "x@example.com"));
    expectRefused(
      await codeSignIn(runtime, sent, "y@example.com"),
      INVITE_ONLY,
    );
    await expect(
      createOutsideEndpoint(runtime, "z@example.com"),
    ).rejects.toThrow(INVITE_ONLY);
  });

  test("a pending invitation admits its address, in any letter case", async () => {
    invite("invited@example.com", "pending", DAY_MS);
    expectOk(await codeSignIn(runtime, sent, "Invited@Example.com"));
  });

  test("an expired, accepted, canceled or rejected invitation admits nobody", async () => {
    invite("late@example.com", "pending", -DAY_MS);
    invite("accepted@example.com", "accepted", DAY_MS);
    invite("canceled@example.com", "canceled", DAY_MS);
    invite("rejected@example.com", "rejected", DAY_MS);
    for (const email of [
      "late@example.com",
      "accepted@example.com",
      "canceled@example.com",
      "rejected@example.com",
    ]) {
      expectRefused(await codeSignIn(runtime, sent, email), INVITE_ONLY);
    }
  });

  test("password sign-up is refused even for an invited or an allowed address", async () => {
    invite("invited@example.com", "pending", DAY_MS);
    await passwordSignUpOff(
      await passwordSignUp(runtime, "invited@example.com"),
    );
    await passwordSignUpOff(await passwordSignUp(runtime, "boss@example.com"));
    expect(runtime.rows("user")).toEqual([]);
  });

  test("an invited address joins by code, and an existing user still signs in with a password", async () => {
    invite("invited@example.com", "pending", DAY_MS);
    expectOk(await codeSignIn(runtime, sent, "invited@example.com"));
    const boss = await signedInBoss();
    const row = runtime.rows("user").find((user) => user.id === boss.userId);
    if (row) row.role = "admin";
    expectOk(
      await runtime.post(
        "/admin/create-user",
        { email: "staff@example.com", name: "Staff", password: "password1234" },
        boss,
      ),
    );
    expectOk(
      await runtime.post("/sign-in/email", {
        email: "staff@example.com",
        password: "password1234",
      }),
    );
  });

  test("an admin may create a user the policy would refuse; a non-admin may not", async () => {
    const boss = await signedInBoss();
    const body = {
      email: "new@example.com",
      name: "New",
      password: "password1234",
    };
    expect((await runtime.post("/admin/create-user", body, boss)).status).toBe(
      403,
    );
    const row = runtime.rows("user").find((user) => user.id === boss.userId);
    if (row) row.role = "admin";
    expectOk(await runtime.post("/admin/create-user", body, boss));
    expect(
      runtime.rows("user").some((user) => user.email === "new@example.com"),
    ).toBe(true);
  });

  test("adminGuard answers 401 without a session and 403 below admin", async () => {
    const guard = (await runtime.importLib("admin-guard.ts")).adminGuard;
    if (typeof guard !== "function") throw new Error("no adminGuard");
    await expect(guard(new Headers())).rejects.toThrow(
      "Authentication is required.",
    );
    const boss = await signedInBoss();
    await expect(guard(new Headers({ cookie: boss.cookie }))).rejects.toThrow(
      "This action is not permitted.",
    );
  });
});

function pathOf(value: unknown, keys: readonly string[]): unknown {
  let at = value;
  for (const key of keys) {
    if (typeof at !== "object" || at === null) return undefined;
    at = Reflect.get(at, key);
  }
  return at;
}

// The policy's database hook, called as better-auth calls it from an OAuth
// callback, with the user the provider described.
async function oauthCreate(
  runtime: Runtime,
  user: { email: string; emailVerified: boolean },
): Promise<unknown> {
  const plugins = signUpPluginsOf(
    (await runtime.importLib("auth-sign-up.ts")).signUpPlugins,
  );
  const init = plugins[0]?.init;
  if (typeof init !== "function") throw new Error("no policy init");
  const result: unknown = await Reflect.apply(init, undefined, [{}]);
  const hook = pathOf(result, [
    "options",
    "databaseHooks",
    "user",
    "create",
    "before",
  ]);
  if (typeof hook !== "function") throw new Error("no create hook");
  const { adapter } = await runtime.context();
  const context = { path: "/callback/:id", context: { adapter } };
  return Reflect.apply(hook, undefined, [user, context]);
}

describe("auth.signUp=invite: what proves an address", () => {
  let runtime: Runtime;
  const sent: Sent[] = [];

  beforeEach(async () => {
    runtime = await createRuntime(
      { signUp: "invite", organizations: true },
      withPolicy(sent, ALLOW_BOSS),
    );
    runtime.rows("invitation").push({
      id: "inv-1",
      organizationId: "org-1",
      email: "invited@example.com",
      role: "member",
      status: "pending",
      inviterId: "someone",
      expiresAt: new Date(Date.now() + DAY_MS),
      createdAt: new Date(),
    });
  });

  afterEach(() => {
    runtime.cleanup();
  });

  test("a social sign-in whose provider does not vouch for the address claims neither an invitation nor allowSignUp", async () => {
    await expect(
      oauthCreate(runtime, {
        email: "invited@example.com",
        emailVerified: false,
      }),
    ).rejects.toThrow(INVITE_ONLY);
    await expect(
      oauthCreate(runtime, { email: "boss@example.com", emailVerified: false }),
    ).rejects.toThrow(INVITE_ONLY);
    await expect(
      oauthCreate(runtime, {
        email: "invited@example.com",
        emailVerified: true,
      }),
    ).resolves.toBeUndefined();
  });

  test("a refused code sign-in leaves no user, account or session behind", async () => {
    expectRefused(
      await codeSignIn(runtime, sent, "stranger@example.com"),
      INVITE_ONLY,
    );
    expect({
      users: runtime.rows("user"),
      accounts: runtime.rows("account"),
      sessions: runtime.rows("session"),
    }).toEqual({ users: [], accounts: [], sessions: [] });
  });
});

describe("auth:make-admin", () => {
  let runtime: Runtime;
  const sent: Sent[] = [];

  beforeEach(async () => {
    runtime = await createRuntime(
      { signUp: "closed", admin: true },
      withPolicy(sent),
    );
  });

  afterEach(() => {
    runtime.cleanup();
  });

  async function makeAdmin(email: string, password?: string): Promise<unknown> {
    const run = (await runtime.importLib("admin-promotion.ts")).makeAdmin;
    if (typeof run !== "function") throw new Error("no makeAdmin");
    return run({ email, password });
  }

  async function existing(email: string, emailVerified: boolean) {
    const trust = await runtime.importLib("auth-server-trust.ts");
    const asTrusted = trust.asTrustedServer;
    if (typeof asTrusted !== "function") throw new Error("no asTrustedServer");
    const context = await runtime.context();
    await asTrusted(() =>
      context.internalAdapter.createUser(
        { email, name: "Owner", emailVerified },
        SEED_SOURCE,
      ),
    );
    const row = runtime.rows("user").find((user) => user.email === email);
    runtime.rows("account").push({
      id: "acc-1",
      userId: row?.id,
      providerId: "credential",
      accountId: row?.id,
      password: "their-hash",
    });
    return { ...row };
  }

  test("an existing unverified user is refused and left unchanged", async () => {
    const before = await existing("taken@example.com", false);
    await expect(makeAdmin("taken@example.com")).rejects.toThrow(
      "has an account whose address is not verified",
    );
    const after = runtime
      .rows("user")
      .find((user) => user.email === "taken@example.com");
    expect(after).toEqual(before);
  });

  test("an existing verified user is promoted; its password and verification are left alone", async () => {
    await existing("owner@example.com", true);
    await expect(makeAdmin("owner@example.com")).resolves.toBe("promoted");
    const user = runtime
      .rows("user")
      .find((row) => row.email === "owner@example.com");
    expect({ role: user?.role, verified: user?.emailVerified }).toEqual({
      role: "admin",
      verified: true,
    });
    expect(runtime.rows("account").map((account) => account.password)).toEqual([
      "their-hash",
    ]);
  });

  test("a password for an existing user is refused", async () => {
    await existing("owner@example.com", true);
    await expect(
      makeAdmin("owner@example.com", "new-password-1"),
    ).rejects.toThrow("AUTH_ADMIN_PASSWORD is refused");
    const user = runtime
      .rows("user")
      .find((row) => row.email === "owner@example.com");
    expect(user?.role).not.toBe("admin");
  });

  test("a new admin is created verified, with the password given", async () => {
    await expect(makeAdmin("first@example.com", "password1234")).resolves.toBe(
      "created",
    );
    const user = runtime
      .rows("user")
      .find((row) => row.email === "first@example.com");
    expect({ role: user?.role, verified: user?.emailVerified }).toEqual({
      role: "admin",
      verified: true,
    });
    expectOk(
      await runtime.post("/sign-in/email", {
        email: "first@example.com",
        password: "password1234",
      }),
    );
  });
});
