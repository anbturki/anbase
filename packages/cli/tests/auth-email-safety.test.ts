import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  createProjectView,
  recordModule,
} from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import {
  AUTH_PORT_PROVIDER_PATH,
  LAYOUT_LOCALE_STEP,
} from "../src/modules/auth/client-config-source";
import {
  AUTH_EMAIL_LIMIT_PATH,
  EMAIL_SECRET_ROUTES,
} from "../src/modules/auth/email-limit";
import { AUTH_SIGN_IN_SECRETS_PATH } from "../src/modules/auth/sign-in-secrets";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import i18nModule from "../src/modules/i18n";
import sharedModule from "../src/modules/shared";
import { createRuntime } from "./auth-runtime-harness";

const REPO = join(import.meta.dir, "../../..");
const LIB = "apps/backend/src/lib";
const AUTH = `${LIB}/auth.ts`;
const AUTH_EMAIL = `${LIB}/auth-email.ts`;
const SECURITY = `${LIB}/auth-security.ts`;
const LAYOUT = "apps/client/src/app/layout.tsx";
const LIMIT_IMPORT =
  'import { authEmailLimitPlugins } from "./auth-email-limit";';
const LIMIT_SPREAD = "    ...authEmailLimitPlugins,";
const WRAPPED = "<AuthPortProvider><NextIntlClientProvider>";

const CREATE_NEXT_APP_LAYOUT = `import "./globals.css";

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
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-email-safety-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
  });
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
  await clientModule.apply(ctx, { sameOriginApiProxy: false });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: false,
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function applyAuth(answers: AuthAnswers): Promise<void> {
  await authModule.apply(ctx, answers);
  recordModule(ctx.manifest, "auth", authModule.version, answers);
}

describe("signInEmailLimit", () => {
  test("on by default: a before-hook plugin auth.ts spreads, and auth-email.ts sends as before", async () => {
    await applyAuth({});
    const limit = await ctx.read(AUTH_EMAIL_LIMIT_PATH);
    expect(limit).toContain("limit: 5,");
    expect(limit).toContain("windowMs: 3600 * 1000,");
    expect(limit).toContain(
      "const limiter = memoryRateLimiter(AUTH_EMAIL_LIMIT);",
    );
    expect(limit).toContain("    before: [");
    for (const route of EMAIL_SECRET_ROUTES) {
      expect(limit).toContain(`  ["${route.path}", "${route.field}"],`);
    }
    expect(limit).toContain('crypto.subtle.importKey("raw"');
    const auth = await ctx.read(AUTH);
    expect(auth).toContain(LIMIT_IMPORT);
    expect(auth).toContain(LIMIT_SPREAD);
    expect(await ctx.read(AUTH_EMAIL)).not.toContain("auth-email-limit");
  });

  test("answers set the limit and window", async () => {
    await applyAuth({ signInEmailLimit: 3, signInEmailWindowSeconds: 600 });
    const limit = await ctx.read(AUTH_EMAIL_LIMIT_PATH);
    expect(limit).toContain("limit: 3,");
    expect(limit).toContain("windowMs: 600 * 1000,");
  });

  test("0 writes no plugin and auth.ts spreads none", async () => {
    await applyAuth({ signInEmailLimit: 0 });
    expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(false);
    expect(await ctx.read(AUTH)).not.toContain("authEmailLimitPlugins");
  });

  test("with no emailed code or link there is nothing to limit", async () => {
    await applyAuth({ methods: ["password", "google"] });
    expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(false);
    expect(await ctx.read(AUTH)).not.toContain("authEmailLimitPlugins");
  });

  test("with combined delivery auth.ts spreads it too", async () => {
    await applyAuth({
      methods: ["emailCode", "emailLink"],
      emailDelivery: "combined",
    });
    expect(await ctx.read(AUTH)).toContain(LIMIT_SPREAD);
  });

  test("turned off while an edited auth.ts still spreads it, the plugin is kept with a warning", async () => {
    await applyAuth({});
    await ctx.write(AUTH, `${await ctx.read(AUTH)}// edited\n`, {
      overwrite: true,
    });
    await applyAuth({ signInEmailLimit: 0 });
    expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(true);
    expect(ctx.warnings.map((warning) => warning.code)).toContain(
      "FILE_IN_USE",
    );
  });

  test("turned on while an edited auth.ts does not spread it, the apply says what to add", async () => {
    await applyAuth({ signInEmailLimit: 0 });
    await ctx.write(AUTH, `${await ctx.read(AUTH)}// edited\n`, {
      overwrite: true,
    });
    await applyAuth({});
    expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(true);
    const manual = ctx.warnings.find(
      (warning) => warning.code === "MANUAL_STEP",
    );
    expect(manual?.message).toContain(
      "does not spread authEmailLimitPlugins, so signInEmailLimit is not enforced",
    );
  });

  test("with the rate-limit module the counts go through its rateLimiter, and back to memory when it goes", async () => {
    await applyAuth({});
    recordModule(ctx.manifest, "rate-limit", "0.1.0", { storage: "database" });
    await authModule.onSiblingApplied?.(ctx, {
      id: "rate-limit",
      version: "0.1.0",
      answers: { storage: "database" },
    });
    const shared = await ctx.read(AUTH_EMAIL_LIMIT_PATH);
    expect(shared).toContain('import { rateLimiter } from "./rate-limit";');
    expect(shared).toContain('keyPrefix: "auth-email:",');
    await authModule.onSiblingReverted?.(ctx, {
      id: "rate-limit",
      version: "0.1.0",
      answers: { storage: "database" },
    });
    expect(await ctx.read(AUTH_EMAIL_LIMIT_PATH)).toContain(
      "memoryRateLimiter(AUTH_EMAIL_LIMIT)",
    );
  });

  test("a backend Worker counting in memory is warned about", async () => {
    recordModule(ctx.manifest, "backend-workers", "0.6.0", {});
    await applyAuth({});
    expect(ctx.warnings.map((warning) => warning.code)).toContain(
      "RATE_LIMIT_PER_ISOLATE",
    );
  });

  test("refuses an out-of-range limit", async () => {
    await expect(applyAuth({ signInEmailLimit: 5000 })).rejects.toThrow(
      "auth: signInEmailLimit must be an integer from 0 to 1000, not 5000.",
    );
  });
});

describe("emailRevokeSibling", () => {
  const SECRETS = AUTH_SIGN_IN_SECRETS_PATH;

  test("default without a Continue page: only a code sign-in revokes, auth.ts spreads the plugin", async () => {
    await applyAuth({});
    const secrets = await ctx.read(SECRETS);
    expect(secrets).toContain('new Set(["/sign-in/email-otp"])');
    const auth = await ctx.read(AUTH);
    expect(auth).toContain(
      'import { signInSecretsPlugins } from "./auth-sign-in-secrets";',
    );
    expect(auth).toContain("...signInSecretsPlugins,");
  });

  test("default with the Continue page in front of links: either sign-in revokes", async () => {
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: true,
    });
    await applyAuth({});
    expect(await ctx.read(SECRETS)).toContain(
      'new Set(["/sign-in/email-otp", "/magic-link/verify"])',
    );
  });

  test("re-applying client with the proxy off moves the default to code, and back to all with it on", async () => {
    const client = (sameOriginApiProxy: boolean) => {
      recordModule(ctx.manifest, "client", clientModule.version, {
        sameOriginApiProxy,
      });
      return authModule.onSiblingApplied?.(ctx, {
        id: "client",
        version: clientModule.version,
        answers: { sameOriginApiProxy },
      });
    };
    await client(true);
    await applyAuth({});
    expect(await ctx.read(SECRETS)).toContain('"/magic-link/verify"');
    await client(false);
    expect(await ctx.read(SECRETS)).toContain(
      'new Set(["/sign-in/email-otp"])',
    );
    await client(true);
    expect(await ctx.read(SECRETS)).toContain('"/magic-link/verify"');
  });

  test("a recorded emailRevokeSibling is kept when client changes", async () => {
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: true,
    });
    await applyAuth({ emailRevokeSibling: "code" });
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: false,
    });
    await authModule.onSiblingApplied?.(ctx, {
      id: "client",
      version: clientModule.version,
      answers: { sameOriginApiProxy: false },
    });
    expect(await ctx.read(SECRETS)).not.toContain('"/magic-link/verify"');
  });

  test("all is honoured without a Continue page too", async () => {
    await applyAuth({ emailRevokeSibling: "all" });
    expect(await ctx.read(SECRETS)).toContain('"/magic-link/verify"');
  });

  test("off writes neither", async () => {
    await applyAuth({ emailRevokeSibling: "off" });
    expect(await ctx.exists(SECRETS)).toBe(false);
    expect(await ctx.read(AUTH)).not.toContain("signInSecretsPlugins");
  });

  test("with only emailCode nothing is written", async () => {
    await applyAuth({ methods: ["password", "emailCode"] });
    expect(await ctx.exists(SECRETS)).toBe(false);
  });

  test("refuses a mode it does not know", async () => {
    await expect(applyAuth({ emailRevokeSibling: "both" })).rejects.toThrow(
      "auth: emailRevokeSibling must be one of all, code, off, not both.",
    );
  });
});

describe("backgroundTasks", () => {
  test("off by default: auth-security.ts has no handler", async () => {
    await applyAuth({});
    expect(await ctx.read(SECURITY)).not.toContain("backgroundTasks");
  });

  test("true hands better-auth's deferred work to the Worker's waitUntil", async () => {
    await applyAuth({ backgroundTasks: true });
    const security = await ctx.read(SECURITY);
    expect(security).toContain(
      'import { currentWorkerContext } from "@anbase/elysia";',
    );
    expect(security).toContain(
      "backgroundTasks: { handler: runInBackground },",
    );
    expect(security).toContain("currentWorkerContext()?.waitUntil(task);");
  });
});

describe("the generated background handler", () => {
  test("inside a Worker request it hands the task to waitUntil; outside one it lets it run", async () => {
    const runtime = await createRuntime({ backgroundTasks: true });
    try {
      const link = join(runtime.dir, "node_modules/@anbase/elysia");
      symlinkSync(join(REPO, "packages/elysia"), link);
      const security = await runtime.importLib("auth-security.ts");
      const handler: unknown = Reflect.get(
        Object(Reflect.get(Object(security.authSecurity), "advanced")),
        "backgroundTasks",
      );
      const run = Reflect.get(Object(handler), "handler");
      if (typeof run !== "function") throw new Error("no background handler");
      const elysia = await import(link);
      const kept: Promise<unknown>[] = [];
      const task = Promise.resolve("sent");
      elysia.runInWorkerScope(
        {
          env: {},
          ctx: {
            waitUntil: (promise: Promise<unknown>) => kept.push(promise),
            passThroughOnException: () => undefined,
          },
        },
        () => run(task),
      );
      expect(kept).toEqual([task]);
      expect(() => run(Promise.resolve("on Bun"))).not.toThrow();
      expect(kept.length).toBe(1);
    } finally {
      runtime.cleanup();
    }
  });
});

describe("anbase upgrade passes the i18n locale to an existing layout", () => {
  async function layoutWithoutLocale(): Promise<void> {
    await applyAuth({});
    await i18nModule.apply(ctx, {});
    recordModule(ctx.manifest, "i18n", i18nModule.version, {});
    expect(await ctx.read(LAYOUT)).toContain(WRAPPED);
  }

  test("the plan names the step and the apply writes locale={locale}", async () => {
    await layoutWithoutLocale();
    const upgrade = authModule.upgrade;
    if (upgrade === undefined) throw new Error("auth has no upgrade hook");
    const view = await createProjectView({ cwd: dir, manifest: ctx.manifest });
    expect(await upgrade.plan(view, {}, {})).toContain(LAYOUT_LOCALE_STEP);
    await upgrade.apply(ctx, {}, {});
    expect(await ctx.read(LAYOUT)).toContain(
      "<AuthPortProvider locale={locale}><NextIntlClientProvider>",
    );
    const again = await createProjectView({ cwd: dir, manifest: ctx.manifest });
    expect(await upgrade.plan(again, {}, {})).not.toContain(LAYOUT_LOCALE_STEP);
  });

  test("a provider edited to take no locale keeps the layout and warns", async () => {
    await layoutWithoutLocale();
    await ctx.write(
      AUTH_PORT_PROVIDER_PATH,
      "export function AuthPortProvider() { return null; }\n",
      { overwrite: true },
    );
    await authModule.upgrade?.apply(ctx, {}, {});
    expect(await ctx.read(LAYOUT)).toContain(WRAPPED);
    expect(ctx.warnings.map((warning) => warning.code)).toContain(
      "MANUAL_STEP",
    );
  });

  test("a layout without the auth provider is never wrapped by the upgrade", async () => {
    await layoutWithoutLocale();
    const unwrapped = (await ctx.read(LAYOUT))
      .replace("<AuthPortProvider>", "")
      .replace("</AuthPortProvider>", "");
    await ctx.write(LAYOUT, unwrapped, { overwrite: true });
    await authModule.upgrade?.apply(ctx, {}, {});
    expect(await ctx.read(LAYOUT)).toBe(unwrapped);
  });
});

describe("a project recorded before the email safety answers", () => {
  const BEFORE_SAFETY = "0.24.0";
  const SIBLINGS = ["client", "email", "rate-limit", "audit", "i18n", "ui"];

  async function applyBeforeSafety(): Promise<void> {
    await authModule.apply(ctx, {
      signInEmailLimit: 0,
      emailRevokeSibling: "off",
    });
    recordModule(ctx.manifest, "auth", BEFORE_SAFETY, {});
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: true,
    });
  }

  test.each(SIBLINGS)(
    "applying %s keeps it without the limit and revocation plugins",
    async (id) => {
      await applyBeforeSafety();
      await authModule.onSiblingApplied?.(ctx, {
        id,
        version: "0.1.0",
        answers: {},
      });
      expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(false);
      expect(await ctx.exists(AUTH_SIGN_IN_SECRETS_PATH)).toBe(false);
      const codes = ctx.warnings.map((warning) => warning.code);
      expect(codes).not.toContain("FILE_IN_USE");
      expect(codes).not.toContain("MANUAL_STEP");
    },
  );

  test("reverting rate-limit writes no limit plugin either", async () => {
    await applyBeforeSafety();
    await authModule.onSiblingReverted?.(ctx, {
      id: "rate-limit",
      version: "0.1.0",
      answers: {},
    });
    expect(await ctx.exists(AUTH_EMAIL_LIMIT_PATH)).toBe(false);
  });

  test("an answer the project recorded since wins over the old value", async () => {
    await applyBeforeSafety();
    recordModule(ctx.manifest, "auth", BEFORE_SAFETY, { signInEmailLimit: 3 });
    await authModule.onSiblingApplied?.(ctx, {
      id: "client",
      version: clientModule.version,
      answers: { sameOriginApiProxy: true },
    });
    expect(await ctx.read(AUTH_EMAIL_LIMIT_PATH)).toContain("limit: 3,");
  });
});
