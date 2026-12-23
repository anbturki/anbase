import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import authModule from "../src/modules/auth";
import {
  AUTH_MODULE_EXTERNAL_PACKAGES,
  PASSKEY_PACKAGE,
} from "../src/modules/auth/better-auth";
import { resolvePasskey } from "../src/modules/auth/passkey-answers";
import { PASSKEY_REFUSALS } from "../src/modules/auth/passkey-source";
import { PASSKEY_PORT_CODE_KEYS } from "../src/modules/auth/passkey-wiring";
import { MODULE_WARNING_CODE } from "../src/modules/warnings";
import { renderAuth } from "./auth-mcp-render";

const REPO = join(import.meta.dir, "../../..");
const PASSKEY = "apps/backend/src/lib/auth-passkey.ts";
const AUTH = "apps/backend/src/lib/auth.ts";
const CLIENT = "apps/client/src/lib/auth-client.ts";
const PORT = "apps/client/src/lib/auth-port.ts";
const ENV_EXAMPLE = ".env.example";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-passkey-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("auth.passkey, generated", () => {
  test("off (the default) generates nothing for passkeys", async () => {
    const ctx = await renderAuth(dir, {});
    const files = await Promise.all(
      [AUTH, CLIENT, PORT, ENV_EXAMPLE].map((path) => ctx.read(path)),
    );
    expect(await ctx.exists(PASSKEY)).toBe(false);
    expect(files.filter((text) => /passkey/i.test(text))).toEqual([]);
  });

  test("on, the plugin trusts the configured origins and RP ID, never the request", async () => {
    const ctx = await renderAuth(dir, { passkey: true });
    const source = await ctx.read(PASSKEY);
    expect(source).toContain('const RP_NAME = "demo";');
    expect(source).toContain("const TRUSTED = config.cors.origins");
    expect(source).toContain("env.AUTH_PASSKEY_RP_ID ?? defaultRpId();");
    expect(source).toContain("    rpID: RP_ID_VALUE,\n");
    expect(source).toContain("    origin: PASSKEY_ORIGINS,\n");
    expect(source).toContain("      requireSession: true,\n");
    expect(source).not.toContain("resolveUser");
    expect(source).toContain(
      '      residentKey: "required",\n      userVerification: "preferred",\n    },',
    );
    expect(source).toContain(
      "const REQUIRE_USER_VERIFICATION: boolean = false;",
    );
    expect(await ctx.read(AUTH)).toContain(
      "    ...passkeyPlugins,\n    ...appAuth.plugins,\n",
    );
    expect(await ctx.read(ENV_EXAMPLE)).toContain("AUTH_PASSKEY_RP_ID=");
  });

  test("on, the client gets passkeyClient and the port a passkey group", async () => {
    const ctx = await renderAuth(dir, { passkey: true });
    const client = await ctx.read(CLIENT);
    expect(client).toContain(
      'import { passkeyClient } from "@better-auth/passkey/client";',
    );
    expect(client).toContain("passkeyClient(), ...appAuthClient.plugins");
    const port = await ctx.read(PORT);
    expect(port).toContain("authClient.signIn.passkey({ autoFill })");
    expect(port).toContain("authClient.passkey.addPasskey({ name })");
    expect(port).toContain("authClient.passkey.listUserPasskeys()");
    expect(port).toContain("authClient.passkey.deletePasskey({ id })");
    expect(port).toContain(
      'import { type AuthPort, PASSKEY_ERROR_CODES, type PasskeySummary } from "@anbase/auth-ui";',
    );
    expect(port).toContain("  AUTH_CANCELLED: PASSKEY_ERROR_CODES.cancelled,");
    expect(port).toContain(
      "  ERROR_CEREMONY_ABORTED: PASSKEY_ERROR_CODES.aborted,",
    );
  });

  test("every code the port and the server send is one @anbase/auth-ui knows", () => {
    const authUi = readFileSync(
      join(REPO, "packages/auth-ui/src/passkey.ts"),
      "utf8",
    );
    for (const key of Object.values(PASSKEY_PORT_CODE_KEYS)) {
      expect(authUi).toContain(`  ${key}: "PASSKEY_`);
    }
    const refusals = [
      ["emailNotVerified", PASSKEY_REFUSALS.emailNotVerified.code],
      ["userNotVerified", PASSKEY_REFUSALS.userNotVerified.code],
    ] as const;
    for (const [key, code] of refusals) {
      expect(authUi).toContain(`  ${key}: "${code}",`);
    }
  });

  test("passkeyRequireVerifiedEmail=false leaves the email check out; the default keeps it", async () => {
    const on = await renderAuth(dir, { passkey: true });
    expect(await on.read(PASSKEY)).toContain("REFUSED.emailNotVerified");
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "anbase-auth-passkey-"));
    const off = await renderAuth(dir, {
      passkey: true,
      passkeyRequireVerifiedEmail: false,
    });
    const source = await off.read(PASSKEY);
    expect(source).not.toContain("REFUSED.emailNotVerified");
    expect(source).not.toContain("passkeyPolicy");
  });

  test("each answer changes what it controls", async () => {
    const ctx = await renderAuth(dir, {
      passkey: true,
      passkeyRpName: 'Acme "Docs"',
      passkeyUserVerification: "required",
      passkeyAttachment: "platform",
    });
    const source = await ctx.read(PASSKEY);
    expect(source).toContain('const RP_NAME = "Acme \\"Docs\\"";');
    expect(source).toContain(
      "const REQUIRE_USER_VERIFICATION: boolean = true;",
    );
    expect(source).toContain(
      '      userVerification: "required",\n      authenticatorAttachment: "platform",\n',
    );
  });

  test("bad recorded answers are refused with the valid values", () => {
    expect(() =>
      resolvePasskey(
        { passkey: true, passkeyUserVerification: "never" },
        "demo",
      ),
    ).toThrow(
      "auth: passkeyUserVerification must be one of preferred, required, not never.",
    );
    expect(() =>
      resolvePasskey({ passkey: true, passkeyRpName: "a\nb" }, "demo"),
    ).toThrow(
      "auth: passkeyRpName takes up to 64 characters with no control characters",
    );
    expect(resolvePasskey({ passkeyRpName: "x" }, "demo")).toBeNull();
  });

  test("the package is pinned at better-auth's version", () => {
    expect(AUTH_MODULE_EXTERNAL_PACKAGES).toContainEqual({
      name: PASSKEY_PACKAGE,
      range: "1.7.7",
    });
  });

  test("turned on over edited auth files, each one is named with what it still needs", async () => {
    const ctx = await renderAuth(dir, {});
    for (const path of [AUTH, CLIENT]) {
      writeFileSync(join(dir, path), `${await ctx.read(path)}// mine\n`);
    }
    const warn = spyOn(ctx.log, "warn");
    await authModule.apply(ctx, { passkey: true });
    const passkeyWarnings = warn.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.startsWith("auth: passkeys are on"));
    expect(passkeyWarnings).toEqual([
      `auth: passkeys are on, but ${AUTH} was left as it is and lacks them; add import { passkeyPlugins } from "./auth-passkey" and ...passkeyPlugins in betterAuth's plugins.`,
      `auth: passkeys are on, but ${CLIENT} was left as it is and lacks them; add import { passkeyClient } from "@better-auth/passkey/client" and passkeyClient() in createAuthClient's plugins.`,
      `auth: passkeys are on, but ${PORT} was left as it is and lacks them; add a passkey group on authPort (signIn, register, list, remove; see the anbase-auth-ui skill).`,
    ]);
  });

  test("passkeyRequireVerifiedEmail=false with the password method warns about pre-hijacking", async () => {
    const ctx = await renderAuth(dir, {});
    const warn = spyOn(ctx.log, "warn");
    await authModule.apply(ctx, {
      passkey: true,
      passkeyRequireVerifiedEmail: false,
    });
    await authModule.apply(ctx, {
      passkey: true,
      passkeyRequireVerifiedEmail: false,
      methods: ["emailCode"],
    });
    const warnings = warn.mock.calls
      .map(([message]) => String(message))
      .filter((message) =>
        message.startsWith("auth: passkeyRequireVerifiedEmail=false"),
      );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("emailAndPassword.requireEmailVerification");
    expect(
      ctx.warnings.filter(
        (warning) =>
          warning.code === MODULE_WARNING_CODE.PASSKEY_UNVERIFIED_EMAIL,
      ),
    ).toEqual([
      {
        code: MODULE_WARNING_CODE.PASSKEY_UNVERIFIED_EMAIL,
        message: warnings[0] ?? "",
        hint: "Keep a verified email required (anbase upgrade auth --answer auth.passkeyRequireVerifiedEmail=true --apply), or require email verification in auth.ts.",
      },
    ]);
  });

  test("anbase upgrade regenerates the auth schema for the passkey table", async () => {
    const ctx = await renderAuth(dir, {});
    const plan = authModule.upgrade?.plan;
    if (!plan) throw new Error("auth has no upgrade plan");
    const off = await plan(ctx, { rateLimitStorage: "memory" });
    const on = await plan(ctx, { rateLimitStorage: "memory", passkey: true });
    expect([off, on]).toEqual([
      [],
      [
        "regenerates packages/db/src/schemas/auth.ts with better-auth's auth generate",
      ],
    ]);
  });

  test("turned off, the file goes once auth.ts stops spreading it; an edited one stays", async () => {
    const ctx = await renderAuth(dir, { passkey: true });
    await authModule.apply(ctx, {});
    expect(await ctx.exists(PASSKEY)).toBe(true);
    rmSync(join(dir, AUTH));
    await authModule.apply(ctx, {});
    expect(await ctx.exists(PASSKEY)).toBe(false);

    await authModule.apply(ctx, { passkey: true });
    writeFileSync(join(dir, PASSKEY), `${await ctx.read(PASSKEY)}// mine\n`);
    rmSync(join(dir, AUTH));
    await authModule.apply(ctx, {});
    expect(await ctx.exists(PASSKEY)).toBe(true);
  });
});
