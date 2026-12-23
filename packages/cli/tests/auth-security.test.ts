import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createLogger, recordModule } from "@anbase/scaffold";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { emailOTP, magicLink } from "better-auth/plugins";
import { recordedBeforeFills } from "../src/answers";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { resolveSecurity } from "../src/modules/auth/security";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import {
  createRuntime,
  LIB,
  RENDERED_AUTH_FILE,
  type Runtime,
} from "./auth-runtime-harness";

const SECURITY_PATH = `${LIB}/auth-security.ts`;
const AUTH_PATH = `${LIB}/auth.ts`;
const PORT_PATH = "apps/client/src/lib/auth-port.ts";

const renderDirs: string[] = [];

afterAll(() => {
  for (const dir of renderDirs) rmSync(dir, { recursive: true, force: true });
});

async function renderAuth(
  answers: AuthAnswers,
  proxy = false,
): Promise<(path: string) => Promise<string>> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-auth-security-"));
  renderDirs.push(dir);
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy: proxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: proxy,
  });
  await authModule.apply(ctx, answers);
  return (path) => ctx.read(path);
}

describe("security answers", () => {
  test("defaults: hashed tokens, the database limiter always on, Secure in production", () => {
    expect(resolveSecurity({})).toEqual({
      tokenStorage: "hashed",
      otpStorage: "hashed",
      rateLimit: "always",
      rateLimitStorage: "database",
      rateLimitWindowSeconds: 10,
      rateLimitMax: 100,
      rateLimitRules: [],
      rateLimitScale: undefined,
      ipAddressHeaders: ["x-forwarded-for"],
      trustedProxies: [],
      secureCookies: "production",
      cookieSameSite: "lax",
      backgroundTasks: false,
    });
  });

  test("otpStorage follows tokenStorage unless set", () => {
    expect(resolveSecurity({ tokenStorage: "plain" }).otpStorage).toBe("plain");
    expect(
      resolveSecurity({ tokenStorage: "plain", otpStorage: "encrypted" })
        .otpStorage,
    ).toBe("encrypted");
  });

  test("SameSite=None without secureCookies=always, and bad values, are refused", () => {
    expect(() => resolveSecurity({ cookieSameSite: "none" })).toThrow(
      "auth: cookieSameSite=none needs secureCookies=always",
    );
    expect(
      resolveSecurity({ cookieSameSite: "none", secureCookies: "always" })
        .cookieSameSite,
    ).toBe("none");
    expect(() => resolveSecurity({ rateLimitStorage: "redis" })).toThrow(
      "auth: rateLimitStorage must be one of database, memory",
    );
    expect(() => resolveSecurity({ rateLimitMax: 0 })).toThrow(
      "auth: rateLimitMax must be an integer from 1 to 1000000, not 0.",
    );
  });

  test("a project recorded before 0.11.0 keeps better-auth's own limiter and Secure flag", () => {
    const manifest = {
      version: 2,
      scope: "@demo",
      appName: "demo",
      preset: "full",
      createdAt: "2026-09-01T00:00:00.000Z",
      modules: {
        auth: {
          version: "0.10.0",
          appliedAt: "2026-09-01T00:00:00.000Z",
          answers: {},
        },
      },
      files: {},
    };
    const fills = recordedBeforeFills([authModule], manifest).map(
      ({ key, value }) => `${key}=${String(value)}`,
    );
    expect(fills).toEqual([
      "rateLimit=production",
      "rateLimitStorage=memory",
      "secureCookies=auto",
      "emailLinkMode=direct",
      "signInEmailLimit=0",
      "emailRevokeSibling=off",
    ]);
  });
});

describe("the rendered security settings", () => {
  test("defaults", async () => {
    const read = await renderAuth({});
    const security = await read(SECURITY_PATH);
    expect(security).toContain('export const OTP_STORAGE = "hashed";');
    expect(security).toContain('export const MAGIC_LINK_STORAGE = "hashed";');
    expect(security).toContain(`  rateLimit: {
    enabled: true,
    storage: "database",
    window: 10,
    max: 100,
    // Per path: { window, max } in seconds, or false to exempt it; "*" matches
    // any text in a segment.
    customRules: {},
  },
  advanced: {
    // Only a header the backend's own proxy sets is trustworthy: a client can
    // send any x-forwarded-for when it reaches the backend directly. With no
    // trusted proxies a multi-hop x-forwarded-for resolves to no client, and
    // every such request shares one bucket (@better-auth/core utils/ip.mjs).
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for"],
      trustedProxies: [],
    },
    useSecureCookies: config.env.isProduction ? true : undefined,
    defaultCookieAttributes: { sameSite: "lax" },
    crossSubDomainCookies: crossSubDomainCookies(),
  },`);
    const config = await read(AUTH_PATH);
    expect(config).toContain("      storeOTP: OTP_STORAGE,\n");
    expect(config).toContain("      storeToken: MAGIC_LINK_STORAGE,\n");
    expect(config).toContain(
      'import { authSecurity, MAGIC_LINK_STORAGE, OTP_STORAGE } from "./auth-security";',
    );
    expect(await read(".env.example")).toContain("AUTH_COOKIE_DOMAIN=");
  });

  test("each answer reaches the file", async () => {
    const read = await renderAuth({
      methods: ["password"],
      tokenStorage: "plain",
      otpStorage: "encrypted",
      rateLimit: "production",
      rateLimitStorage: "memory",
      rateLimitWindowSeconds: 60,
      rateLimitMax: 20,
      secureCookies: "always",
      cookieSameSite: "strict",
    });
    const security = await read(SECURITY_PATH);
    expect(security).toContain('export const OTP_STORAGE = "encrypted";');
    expect(security).toContain('export const MAGIC_LINK_STORAGE = "plain";');
    expect(security).toContain(`    enabled: config.env.isProduction,
    storage: "memory",
    window: 60,
    max: 20,`);
    expect(security).toContain("    useSecureCookies: true,");
    expect(security).toContain('{ sameSite: "strict" }');
    expect(await read(AUTH_PATH)).toContain(
      'import { authSecurity } from "./auth-security";',
    );
  });

  test("a published magic link lands failures on the web app's error page", async () => {
    const published = await (await renderAuth({}, true))(PORT_PATH);
    expect(published).toContain(
      'import { SENT_LINKS } from "@demo/shared/sent-links";',
    );
    expect(published).toContain(`          callbackURL: callbackUrl,
          errorCallbackURL: SENT_LINKS.errorPage.published,
`);
    const unpublished = await (await renderAuth({}))(PORT_PATH);
    expect(unpublished).not.toContain("errorCallbackURL");
  });
});

function disabledPathsOf(dir: string): string[] {
  const source = readFileSync(join(dir, LIB, RENDERED_AUTH_FILE), "utf8");
  const block = /disabledPaths: \[([^\]]*)\]/.exec(source)?.[1] ?? "";
  return [...block.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
}

function isPluginList(value: unknown): value is BetterAuthPlugin[] {
  return Array.isArray(value);
}

describe("the rendered settings in better-auth", () => {
  let runtime: Runtime;
  const codes: string[] = [];
  const links: string[] = [];

  beforeAll(async () => {
    runtime = await createRuntime(
      { methods: ["emailCode", "emailLink"], rateLimitStorage: "memory" },
      async (importLib, dir) => {
        const security = await importLib("auth-security.ts");
        const plugins: unknown = [
          emailOTP({
            storeOTP: security.OTP_STORAGE === "hashed" ? "hashed" : "plain",
            sendVerificationOTP: async ({ otp }) => {
              codes.push(otp);
            },
          }),
          magicLink({
            storeToken:
              security.MAGIC_LINK_STORAGE === "hashed" ? "hashed" : "plain",
            sendMagicLink: async ({ token }) => {
              links.push(token);
            },
          }),
        ];
        const options: Partial<BetterAuthOptions> = {
          disabledPaths: disabledPathsOf(dir),
          plugins: isPluginList(plugins) ? plugins : [],
        };
        const authSecurity = security.authSecurity;
        if (typeof authSecurity === "object" && authSecurity !== null) {
          Object.assign(options, authSecurity);
        }
        return options;
      },
    );
  });

  afterAll(() => runtime.cleanup());

  test("the emailed code and link token are not what the verification table holds", async () => {
    await runtime.post("/email-otp/send-verification-otp", {
      email: "otp@example.com",
      type: "sign-in",
    });
    await runtime.post("/sign-in/magic-link", { email: "link@example.com" });
    const stored = runtime.rows("verification").map((row) => String(row.value));
    const code = codes[0] ?? "";
    const token = links[0] ?? "";
    expect({ code: code.length, token: token.length }).toEqual({
      code: 6,
      token: 32,
    });
    expect(stored.some((value) => value.includes(code))).toBe(false);
    expect(
      runtime
        .rows("verification")
        .some((row) => String(row.identifier).includes(token)),
    ).toBe(false);
  });

  test("password routes answer 404 when password sign-in is left out", async () => {
    for (const path of [
      "/sign-in/email",
      "/sign-up/email",
      "/request-password-reset",
    ]) {
      const reply = await runtime.post(path, {
        email: "x@example.com",
        password: "password1234",
        name: "x",
      });
      expect({ path, status: reply.status }).toEqual({ path, status: 404 });
    }
  });

  test("the limiter runs outside production", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const reply = await runtime.post("/email-otp/send-verification-otp", {
        email: "burst@example.com",
        type: "sign-in",
      });
      statuses.push(reply.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
