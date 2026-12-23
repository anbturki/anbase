import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  type Logger,
  recordModule,
  writeBase,
} from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { sendVerificationCodeSource } from "../src/modules/auth/auth-email-source";
import { FRAMING_RELEASE } from "../src/modules/auth/frame-headers";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import i18nModule from "../src/modules/i18n";
import sharedModule from "../src/modules/shared";
import uiModule from "../src/modules/ui";

const LIB = "apps/backend/src/lib";
const AUTH = `${LIB}/auth.ts`;
const AUTH_EMAIL = `${LIB}/auth-email.ts`;
const SIGN_IN_EMAIL = `${LIB}/auth-sign-in-email.ts`;
const SENT_LINKS = "packages/shared/sent-links/index.ts";
const CONFIRM_PAGE = "apps/client/src/app/auth/sign-in-link/page.tsx";
const CONFIRM_COMPONENT =
  "apps/client/src/components/auth/sign-in-link-confirm.tsx";
const ERROR_NOTICE = "apps/client/src/components/auth/auth-error-notice.tsx";
const PROVIDER = "apps/client/src/providers/auth-port-provider.tsx";
const LAYOUT = "apps/client/src/app/layout.tsx";
const GLOBALS = "apps/client/src/app/globals.css";

const PASSWORDLESS = ["emailCode", "emailLink"] as const;
const COMBINED: AuthAnswers = {
  methods: PASSWORDLESS,
  emailDelivery: "combined",
};
const SEPARATE: AuthAnswers = { methods: PASSWORDLESS };

// What auth 0.11.0 wrote: a provider with no locale prop.
const PROVIDER_0_11 = `"use client";

import { AuthConfigProvider, AuthPortProvider as PortProvider } from "@anbase/auth-ui";
import type { ReactNode } from "react";
import { authConfig } from "../lib/auth-config";
import { authPort } from "../lib/auth-port";

export function AuthPortProvider({ children }: { children: ReactNode }) {
  return (
    <PortProvider value={authPort}>
      <AuthConfigProvider value={authConfig}>{children}</AuthConfigProvider>
    </PortProvider>
  );
}
`;

const LAYOUT_SOURCE = `import type { Metadata } from "next";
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

let dirs: string[] = [];
let warnings: string[] = [];

const recordingLog: Logger = {
  info: () => undefined,
  warn: (message) => warnings.push(message),
  error: () => undefined,
  debug: () => undefined,
  step: () => undefined,
};

async function project(sameOriginApiProxy = false): Promise<Ctx> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-cli-email-switch-"));
  dirs.push(dir);
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: recordingLog,
  });
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await ctx.write(LAYOUT, LAYOUT_SOURCE);
  await ctx.write(GLOBALS, '@import "tailwindcss";\n');
  await clientModule.apply(ctx, { sameOriginApiProxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy,
  });
  return ctx;
}

async function withAuth(answers: AuthAnswers, proxy = false): Promise<Ctx> {
  const ctx = await project(proxy);
  await authModule.apply(ctx, answers);
  recordModule(ctx.manifest, "auth", authModule.version, answers);
  return ctx;
}

const NEXT_CONFIG = "apps/client/next.config.ts";
const PLAIN_NEXT_CONFIG = "export default {};\n";
const SAME_SITE_NONE: AuthAnswers = {
  cookieSameSite: "none",
  secureCookies: "always",
  methods: PASSWORDLESS,
};

const OWN_CSP_CONFIG = `import { withPreset } from "@anbase/next";
export default withPreset({
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'self'" }] }];
  },
});
`;

/** auth with SameSite=None over a next.config.ts the project rewrote. */
async function framedAuth(nextConfig: string): Promise<void> {
  const ctx = await project(true);
  await ctx.write(NEXT_CONFIG, nextConfig, { overwrite: true });
  await authModule.apply(ctx, SAME_SITE_NONE);
}

// What `anbase upgrade --apply` does to owned files before its after-apply
// step: writes the render of the new answers over them.
async function writeRenderOf(
  ctx: Ctx,
  answers: AuthAnswers,
  paths: readonly string[],
  proxy = false,
): Promise<void> {
  const render = await withAuth(answers, proxy);
  for (const path of paths) {
    await ctx.write(path, await render.read(path), { overwrite: true });
  }
  recordModule(ctx.manifest, "auth", authModule.version, answers);
}

const NAMED_IMPORT = /import (?:type )?\{([^}]*)\} from "\.\/([^"]+)";/g;

/** Every `./x` named import in the backend lib that tsc would reject: a missing file or export. */
function brokenImports(ctx: Ctx): string[] {
  const lib = join(ctx.cwd, LIB);
  const broken: string[] = [];
  for (const file of readdirSync(lib).filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(join(lib, file), "utf8");
    for (const [, names = "", target = ""] of source.matchAll(NAMED_IMPORT)) {
      const path = join(lib, `${target}.ts`);
      if (!existsSync(path)) {
        broken.push(`${file}: ./${target} is missing`);
        continue;
      }
      const exported = readFileSync(path, "utf8");
      for (const part of names.split(",")) {
        const name = part.trim().replace(/^type /, "");
        if (name === "") continue;
        const declared = new RegExp(
          `export (?:async )?(?:function|const|let|type|interface) ${name}\\b|export \\{ (?:\\w+ as )?${name} \\} from`,
        );
        if (!declared.test(exported)) {
          broken.push(`${file}: ${name} is not exported by ./${target}`);
        }
      }
    }
  }
  return broken;
}

beforeEach(() => {
  warnings = [];
});

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe("emailDelivery combined -> separate", () => {
  test("upgrade deletes the unedited sign-in email file, leaving every import resolvable", async () => {
    const ctx = await withAuth(COMBINED);
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(true);
    const plan = (await authModule.upgrade?.plan?.(ctx, SEPARATE)) ?? [];
    expect(plan).toContain(`deletes ${SIGN_IN_EMAIL} while it is as generated`);

    await writeRenderOf(ctx, SEPARATE, [AUTH, AUTH_EMAIL]);
    expect(brokenImports(ctx)).toContain(
      "auth-sign-in-email.ts: deliverAuthEmail is not exported by ./auth-email",
    );
    await authModule.upgrade?.apply(ctx, SEPARATE);
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(false);
    expect(brokenImports(ctx)).toEqual([]);
  });

  test("an edited file is kept, with a warning naming it and why it must go", async () => {
    const ctx = await withAuth(COMBINED);
    const edited = `${await ctx.read(SIGN_IN_EMAIL)}// ours\n`;
    await ctx.write(SIGN_IN_EMAIL, edited, { overwrite: true });
    await writeRenderOf(ctx, SEPARATE, [AUTH, AUTH_EMAIL]);
    await authModule.upgrade?.apply(ctx, SEPARATE);
    expect(await ctx.read(SIGN_IN_EMAIL)).toBe(edited);
    expect(warnings).toContain(
      `${SIGN_IN_EMAIL} is no longer generated and has local changes, so it was kept; delete it by hand if nothing needs it: it imports deliverAuthEmail, which auth-email.ts no longer exports.`,
    );
  });

  test("add --force keeps the file while auth.ts still spreads it, and auth-email.ts keeps deliverAuthEmail", async () => {
    const ctx = await withAuth(COMBINED);
    await authModule.apply(ctx, SEPARATE);
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(true);
    expect(brokenImports(ctx)).toEqual([]);
    expect(warnings).toContain(
      `${AUTH} still spreads signInEmailPlugins, so ${SIGN_IN_EMAIL} was kept; run anbase upgrade auth --apply to move both to separate delivery.`,
    );
  });
});

describe("emailLinkMode confirm -> direct", () => {
  test("upgrade deletes the unedited page and form once the table drops the entry", async () => {
    const ctx = await withAuth({}, true);
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(true);
    const direct: AuthAnswers = { emailLinkMode: "direct" };
    await writeRenderOf(ctx, direct, [SENT_LINKS], true);
    await authModule.upgrade?.apply(ctx, direct);
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(false);
    expect(await ctx.exists(CONFIRM_COMPONENT)).toBe(false);
    expect(await ctx.read(SENT_LINKS)).not.toContain("magicLinkConfirm");
  });

  test("an edited page is kept with a warning, and so is the form it still imports", async () => {
    const ctx = await withAuth({}, true);
    const edited = `${await ctx.read(CONFIRM_PAGE)}// ours\n`;
    expect(edited).toContain("@/components/auth/sign-in-link-confirm");
    await ctx.write(CONFIRM_PAGE, edited, { overwrite: true });
    await authModule.upgrade?.apply(ctx, { emailLinkMode: "direct" });
    expect(await ctx.read(CONFIRM_PAGE)).toBe(edited);
    expect(await ctx.exists(CONFIRM_COMPONENT)).toBe(true);
    expect(warnings.join("\n")).toContain(
      `${CONFIRM_PAGE} is no longer generated and has local changes`,
    );
  });

  test("a deleted page's form stays while another file imports it", async () => {
    const ctx = await withAuth({}, true);
    const own = "apps/client/src/app/login/page.tsx";
    await ctx.write(
      own,
      'import { SignInLinkConfirm } from "@/components/auth/sign-in-link-confirm";\nexport default SignInLinkConfirm;\n',
    );
    await authModule.upgrade?.apply(ctx, { emailLinkMode: "direct" });
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(false);
    expect(await ctx.exists(CONFIRM_COMPONENT)).toBe(true);
    expect(warnings).toContain(
      `${CONFIRM_COMPONENT} was kept: ${own} still imports it.`,
    );
  });

  test("direct and a new publishedPrefix in one upgrade delete the page at the old prefix", async () => {
    const ctx = await withAuth({}, true);
    const moved: AuthAnswers = {
      emailLinkMode: "direct",
      publishedPrefix: "/account",
    };
    await writeRenderOf(ctx, moved, [SENT_LINKS], true);
    await authModule.upgrade?.apply(ctx, moved);
    expect(await ctx.exists(CONFIRM_PAGE)).toBe(false);
    expect(await ctx.exists(CONFIRM_COMPONENT)).toBe(false);
  });
});

describe("retiring reads the stored base first", () => {
  test("a hand-set expiry is an edit when a base is stored: the file is kept", async () => {
    const ctx = await withAuth(COMBINED);
    const generated = await ctx.read(SIGN_IN_EMAIL);
    await writeBase(ctx.cwd, SIGN_IN_EMAIL, generated);
    const edited = generated.replace(
      "SIGN_IN_EMAIL_EXPIRES_IN = 300;",
      "SIGN_IN_EMAIL_EXPIRES_IN = 1234;",
    );
    await ctx.write(SIGN_IN_EMAIL, edited, { overwrite: true });
    await writeRenderOf(ctx, SEPARATE, [AUTH, AUTH_EMAIL]);
    await authModule.upgrade?.apply(ctx, SEPARATE);
    expect(await ctx.read(SIGN_IN_EMAIL)).toBe(edited);
    expect(warnings.join("\n")).toContain(
      `${SIGN_IN_EMAIL} is no longer generated and has local changes`,
    );
  });

  test("the unedited file matching its base goes", async () => {
    const ctx = await withAuth(COMBINED);
    await writeBase(ctx.cwd, SIGN_IN_EMAIL, await ctx.read(SIGN_IN_EMAIL));
    await writeRenderOf(ctx, SEPARATE, [AUTH, AUTH_EMAIL]);
    await authModule.upgrade?.apply(ctx, SEPARATE);
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(false);
  });

  test("with no base, a file rendered from the recorded answers goes", async () => {
    const recorded: AuthAnswers = { ...COMBINED, emailExpiresInSeconds: 900 };
    const ctx = await withAuth(recorded);
    await writeRenderOf(ctx, SEPARATE, [AUTH, AUTH_EMAIL]);
    recordModule(ctx.manifest, "auth", authModule.version, recorded);
    await authModule.upgrade?.apply(ctx, SEPARATE);
    expect(await ctx.exists(SIGN_IN_EMAIL)).toBe(false);
  });
});

describe("the layout passes the i18n locale only to a provider that takes it", () => {
  test("a 0.11.0 provider gets no locale prop when i18n is added", async () => {
    const ctx = await withAuth({});
    await ctx.write(PROVIDER, PROVIDER_0_11, { overwrite: true });
    await i18nModule.apply(ctx, {});
    recordModule(ctx.manifest, "i18n", i18nModule.version, {});
    await authModule.onSiblingApplied?.(ctx, {
      id: "i18n",
      version: i18nModule.version,
      answers: {},
    });
    const layout = await ctx.read(LAYOUT);
    expect(layout).toContain("<AuthPortProvider><NextIntlClientProvider>");
    expect(layout).not.toContain("locale={locale}");
  });

  test("the current provider gets it", async () => {
    const ctx = await withAuth({});
    await i18nModule.apply(ctx, {});
    recordModule(ctx.manifest, "i18n", i18nModule.version, {});
    await authModule.onSiblingApplied?.(ctx, {
      id: "i18n",
      version: i18nModule.version,
      answers: {},
    });
    expect(await ctx.read(LAYOUT)).toContain(
      "<AuthPortProvider locale={locale}>",
    );
    expect(await ctx.read(PROVIDER)).toContain("locale?: string;");
  });
});

describe("generated pages", () => {
  test("take every class from the auth config, with no literal fallbacks", async () => {
    const ctx = await withAuth({}, true);
    for (const path of [CONFIRM_COMPONENT, ERROR_NOTICE]) {
      const source = await ctx.read(path);
      expect(source).toContain("<main className={elements.root}>");
      expect(source).not.toContain("??");
      expect(source).not.toContain("flex h-full");
    }
    expect(await ctx.read(CONFIRM_COMPONENT)).toContain(
      'useAuthElements("signInLink")',
    );
  });

  test("Tailwind scans @anbase/auth-ui, where the default classes live", async () => {
    const ctx = await withAuth({});
    expect(await ctx.read(GLOBALS)).toContain(
      '@source "../../node_modules/@anbase/auth-ui/dist";',
    );
  });

  test("the confirm form is rendered on the server, with no client-only gate", async () => {
    const ctx = await withAuth({}, true);
    const form = await ctx.read(CONFIRM_COMPONENT);
    expect(form).toContain("{fields !== null ? (");
    expect(form).not.toContain("useSyncExternalStore");
  });

  test("warns about framing only when the session cookie is SameSite=None", async () => {
    await withAuth({}, true);
    expect(warnings.join("\n")).not.toContain("frame-ancestors");
    await framedAuth(PLAIN_NEXT_CONFIG);
    expect(warnings).toContain(
      "auth: with cookieSameSite=none another site can frame /auth/sign-in-link and sign the visitor in; apps/client/next.config.ts does not call @anbase/next's withPreset with framing on, so nothing sends frame headers: call withPreset(nextConfig), or send X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none' for /auth/:path* from its headers() (see the anbase-next skill, \"Frame headers\").",
    );
  });

  test("no framing warning while next.config.ts calls withPreset, which sends the headers", async () => {
    const ctx = await withAuth(SAME_SITE_NONE, true);
    expect(await ctx.read(NEXT_CONFIG)).toContain("withPreset(nextConfig)");
    expect(warnings.join("\n")).not.toContain("can frame");
  });

  test("a withPreset call inside a comment does not count", async () => {
    await framedAuth(
      "// export default withPreset(nextConfig);\n/* withPreset( */\nexport default {};\n",
    );
    expect(warnings.join("\n")).toContain(
      "does not call @anbase/next's withPreset",
    );
  });

  test("an @anbase/next older than the framing release is named, with the bun add", async () => {
    const ctx = await project(true);
    const pkg = "apps/client/node_modules/@anbase/next/package.json";
    await ctx.write(pkg, '{ "name": "@anbase/next", "version": "0.5.2" }\n');
    await authModule.apply(ctx, SAME_SITE_NONE);
    expect(warnings.join("\n")).toContain(
      `apps/client has @anbase/next 0.5.2, whose withPreset sends no frame headers; run bun add @anbase/next@^${FRAMING_RELEASE} in apps/client`,
    );
  });

  test("with nothing installed, the declared @anbase/next range is read instead", async () => {
    const ctx = await project(true);
    await ctx.write(
      "apps/client/package.json",
      '{ "name": "client", "dependencies": { "@anbase/next": "^0.5.2" } }\n',
      { overwrite: true },
    );
    await authModule.apply(ctx, SAME_SITE_NONE);
    expect(warnings.join("\n")).toContain("apps/client has @anbase/next 0.5.2");
  });

  test("a project Content-Security-Policy without frame-ancestors is named", async () => {
    await framedAuth(OWN_CSP_CONFIG);
    expect(warnings.join("\n")).toContain(
      "sets its own Content-Security-Policy, which replaces withPreset's on the paths it covers; add frame-ancestors 'none' to it for /auth/:path*",
    );
  });

  test("own framing settings ask to check they still cover the published prefix", async () => {
    await framedAuth(
      'import { withPreset } from "@anbase/next";\nexport default withPreset({}, { framing: { sources: ["/app/:path*"] } });\n',
    );
    expect(warnings.join("\n")).toContain(
      "passes its own framing settings to withPreset; check they still deny framing for /auth/:path*",
    );
  });

  test("a codeLength change a re-apply cannot write names both edits to make", async () => {
    const ctx = await withAuth({});
    warnings = [];
    await authModule.apply(ctx, { codeLength: 8 });
    expect(warnings.filter((line) => line.includes("codeLength"))).toEqual([
      "auth: apps/backend/src/lib/auth.ts was left as it is, so codeLength 8 is not in it; set otpLength: 8 in its emailOTP({ ... }) by hand, so the server and the client agree on the code length.",
      "auth: apps/client/src/lib/auth-config.ts was left as it is, so codeLength 8 is not in it; set emailCode: { length: 8 } in its resolveAuthConfig({ ... }) by hand, so the server and the client agree on the code length.",
    ]);
    warnings = [];
    await authModule.apply(ctx, {});
    expect(warnings.join("\n")).not.toContain("codeLength");
  });

  test("warns again when withPreset is called with framing: false", async () => {
    await framedAuth(
      'import { withPreset } from "@anbase/next";\nexport default withPreset({}, { framing: false });\n',
    );
    expect(warnings.join("\n")).toContain("can frame /auth/sign-in-link");
  });

  test("the @source line survives ui rewriting the stylesheet after auth", async () => {
    const ctx = await withAuth({});
    await uiModule.apply(ctx, {});
    recordModule(ctx.manifest, "ui", uiModule.version, {});
    expect(await ctx.read(GLOBALS)).not.toContain("@anbase/auth-ui/dist");
    await authModule.onSiblingApplied?.(ctx, {
      id: "ui",
      version: uiModule.version,
      answers: {},
    });
    expect(await ctx.read(GLOBALS)).toContain(
      '@source "../../node_modules/@anbase/auth-ui/dist";',
    );
  });

  test("the confirm page keeps the token out of other origins' Referer and still posts a real Origin", async () => {
    const ctx = await withAuth({}, true);
    expect(await ctx.read(CONFIRM_PAGE)).toContain(
      'export const metadata: Metadata = { referrer: "same-origin" };',
    );
  });
});

describe("the no-transport stub and the copy", () => {
  test("the combined stub logs the message kind, never the subject that may hold the code", async () => {
    const ctx = await withAuth(COMBINED);
    const stub = await ctx.read(AUTH_EMAIL);
    expect(stub).toContain(
      'export const AUTH_EMAIL_KINDS = ["sign-in", "invitation"] as const;',
    );
    expect(stub).toContain("  kind: AuthEmailKind,\n  _to: string,");
    expect(stub).toContain('{ kind, transport: "none" }');
    expect(await ctx.read(SIGN_IN_EMAIL)).toContain(
      "await deliverAuthEmail(AUTH_EMAIL_KIND.signIn, to, message);",
    );
    expect(stub).not.toContain("message.subject");
  });

  test("the lone verification code email is written from one source", async () => {
    const separate = await withAuth(SEPARATE);
    const combined = await withAuth(COMBINED);
    const once = sendVerificationCodeSource(6);
    expect(await separate.read(AUTH)).toContain(once);
    expect(await combined.read(SIGN_IN_EMAIL)).toContain(once);
  });

  test("emailLocale=ar writes the Arabic set right to left; en writes nothing extra", async () => {
    const arabic = await withAuth({ ...COMBINED, emailLocale: "ar" });
    const source = await arabic.read(SIGN_IN_EMAIL);
    expect(source).toContain(
      'import { SIGN_IN_EMAIL_MESSAGES_AR, signInEmailTemplate } from "@anbase/email";',
    );
    expect(source).toContain(`  messages: SIGN_IN_EMAIL_MESSAGES_AR,
  locale: { lang: "ar", dir: "rtl" },
});`);
    const english = await withAuth(COMBINED);
    expect(await english.read(SIGN_IN_EMAIL)).toContain(`  codeInSubject: false,
});`);
    expect(await english.read(SIGN_IN_EMAIL)).not.toContain("colorSchemes");
    await expect(withAuth({ ...COMBINED, emailLocale: "fr" })).rejects.toThrow(
      "auth: emailLocale must be one of en, ar, not fr.",
    );
  });
});
