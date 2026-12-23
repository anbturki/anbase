import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { type Ctx, createCtx, recordModule } from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import emailModule from "../src/modules/email";
import i18nModule from "../src/modules/i18n";
import sharedModule from "../src/modules/shared";
import { anbaseSpec } from "../src/versions";

const LIB = "apps/backend/src/lib";
const AUTH = `${LIB}/auth.ts`;
const SIGN_IN_EMAIL = `${LIB}/auth-sign-in-email.ts`;
const AUTH_EMAIL = `${LIB}/auth-email.ts`;
const PORT = "apps/client/src/lib/auth-port.ts";
const SENT_LINKS = "packages/shared/sent-links/index.ts";
const CONFIRM_PAGE = "apps/client/src/app/auth/sign-in-link/page.tsx";
const CONFIRM_COMPONENT =
  "apps/client/src/components/auth/sign-in-link-confirm.tsx";
const LAYOUT = "apps/client/src/app/layout.tsx";
const PASSWORDLESS = ["emailCode", "emailLink"] as const;

const CREATE_NEXT_APP_LAYOUT = `import type { Metadata } from "next";
import "./globals.css";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-email-sign-in-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function applyBase(sameOriginApiProxy: boolean): Promise<void> {
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write(
    "apps/client/package.json",
    JSON.stringify({ name: "client", scripts: {} }),
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await ctx.write(LAYOUT, CREATE_NEXT_APP_LAYOUT);
  await clientModule.apply(ctx, { sameOriginApiProxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy,
  });
}

async function applyAuth(
  answers: AuthAnswers,
  sameOriginApiProxy = false,
): Promise<void> {
  await applyBase(sameOriginApiProxy);
  await authModule.apply(ctx, answers);
  recordModule(ctx.manifest, "auth", authModule.version, answers);
}

function added(): string[] {
  return ctx.recorded
    .filter((command) => command.args[0] === "add")
    .map(
      (command) =>
        `${relative(dir, command.cwd)}: ${command.args.slice(1).join(" ")}`,
    );
}

describe("emailDelivery", () => {
  test("separate, the default, writes what it wrote before", async () => {
    await applyAuth({});
    const auth = await ctx.read(AUTH);
    expect(auth).not.toContain("expiresIn");
    expect(auth).not.toContain("send-verification-otp");
    expect(auth).toContain("magicLink({");
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(false);
    expect(await ctx.read(AUTH_EMAIL)).not.toContain("deliverAuthEmail");
    expect(await ctx.read(PORT)).toContain(
      "authClient.emailOtp.sendVerificationOtp(",
    );
  });

  test("a moved expiry is written into both plugins", async () => {
    await applyAuth({ emailExpiresInSeconds: 600 });
    const auth = await ctx.read(AUTH);
    expect(auth.match(/ {6}expiresIn: 600,\n/g)).toHaveLength(2);
  });

  test("combined sends both parts from the magic-link endpoint and closes the code-only one", async () => {
    await applyAuth({ methods: PASSWORDLESS, emailDelivery: "combined" });
    const auth = await ctx.read(AUTH);
    expect(auth).toContain("    ...signInEmailPlugins((url) => url),\n");
    expect(auth).toContain('    "/email-otp/send-verification-otp",\n');
    expect(auth).not.toContain("magicLink({");
    expect(auth).not.toContain("OTP_STORAGE");
    expect(auth).toContain(
      'import { signInEmailPlugins } from "./auth-sign-in-email";',
    );

    const signIn = await ctx.read(SIGN_IN_EMAIL);
    expect(signIn).toContain("export const SIGN_IN_EMAIL_EXPIRES_IN = 300;");
    expect(signIn).toContain('appName: "demo",');
    expect(signIn).toContain("auth.api.createVerificationOTP({");
    expect(added()).toContain(`apps/backend: ${anbaseSpec("@anbase/email")}`);

    expect(await ctx.read(AUTH_EMAIL)).toContain(
      "export async function deliverAuthEmail(",
    );
    const port = await ctx.read(PORT);
    expect(port).toContain("send: async ({ identifier, callbackUrl }) =>");
    expect(port).not.toContain("sendVerificationOtp");
  });

  test("combined emails the published link when the proxy is on", async () => {
    await applyAuth({ methods: PASSWORDLESS, emailDelivery: "combined" }, true);
    expect(await ctx.read(AUTH)).toContain(
      '...signInEmailPlugins((url) =>\n      publishedUrl("magicLinkVerify", url, env.WEB_APP_URL)),',
    );
  });

  test("combined needs both email methods", async () => {
    await baseModule.apply(ctx, {});
    await expect(
      authModule.apply(ctx, {
        methods: ["emailLink"],
        emailDelivery: "combined",
      }),
    ).rejects.toThrow(
      "auth: emailDelivery=combined sends the code and the link in one message, so methods must include emailCode and emailLink.",
    );
  });

  test("adding email later swaps the stub for the real delivery, keeping deliverAuthEmail", async () => {
    await applyAuth({ methods: PASSWORDLESS, emailDelivery: "combined" });
    expect(await ctx.read(AUTH_EMAIL)).toContain('transport: "none"');
    await emailModule.apply(ctx, {});
    recordModule(ctx.manifest, "email", emailModule.version, {});
    await authModule.onSiblingApplied?.(ctx, {
      id: "email",
      version: emailModule.version,
      answers: {},
    });
    const wired = await ctx.read(AUTH_EMAIL);
    expect(wired).toContain("await email.send({ to, ...message });");
    expect(wired).toContain(
      'import type { RenderedEmail } from "@anbase/email";',
    );
  });
});

describe("emailLinkMode", () => {
  test("confirm, the default, puts a page in front of the link and a form entry in the table", async () => {
    await applyAuth({}, true);
    const table = await ctx.read(SENT_LINKS);
    expect(table).toContain(
      'import { createSentLinks, SENT_LINK_FORWARD } from "@anbase/sent-links";',
    );
    expect(table).toContain(`  magicLinkConfirm: {
    published: "/auth/sign-in-link/confirm",
    internal: "/api/auth/magic-link/verify",
    forward: SENT_LINK_FORWARD.formAsQuery,
  },`);
    const page = await ctx.read(CONFIRM_PAGE);
    expect(page).toContain("action={SENT_LINKS.magicLinkConfirm.published}");
    expect(page).toContain(
      'export const metadata: Metadata = { referrer: "same-origin" };',
    );
    expect(await ctx.read(CONFIRM_COMPONENT)).toContain(
      '<form method="post" action={action}',
    );
  });

  test("direct keeps the link spent on its first GET, with no page", async () => {
    await applyAuth({ emailLinkMode: "direct" }, true);
    expect(await ctx.read(SENT_LINKS)).not.toContain("magicLinkConfirm");
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(false);
  });

  test("without the proxy there is no web page, so nothing is added", async () => {
    await applyAuth({});
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(false);
    expect(await ctx.exists(SENT_LINKS)).toBe(false);
  });

  test("an unknown mode is refused", async () => {
    await baseModule.apply(ctx, {});
    await expect(
      authModule.apply(ctx, { emailLinkMode: "maybe" }),
    ).rejects.toThrow(
      "auth: emailLinkMode must be one of confirm, direct, not maybe.",
    );
  });
});

describe("the auth provider follows the i18n locale", () => {
  test("i18n applied first", async () => {
    await applyBase(false);
    await i18nModule.apply(ctx, {});
    recordModule(ctx.manifest, "i18n", i18nModule.version, {});
    await authModule.apply(ctx, {});
    expect(await ctx.read(LAYOUT)).toContain(
      "<AuthPortProvider locale={locale}>{children}</AuthPortProvider>",
    );
  });

  test("i18n applied after auth", async () => {
    await applyAuth({});
    expect(await ctx.read(LAYOUT)).toContain(
      "<AuthPortProvider>{children}</AuthPortProvider>",
    );
    await i18nModule.apply(ctx, {});
    recordModule(ctx.manifest, "i18n", i18nModule.version, {});
    await authModule.onSiblingApplied?.(ctx, {
      id: "i18n",
      version: i18nModule.version,
      answers: {},
    });
    const layout = await ctx.read(LAYOUT);
    expect(layout).toContain("<AuthPortProvider locale={locale}>");
    expect(layout).toContain("const locale = (await getLocale()) as Locale;");
  });
});
