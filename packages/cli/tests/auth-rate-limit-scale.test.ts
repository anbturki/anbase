import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Ctx,
  createCtx,
  createLogger,
  newManifest,
  recordModule,
} from "@anbase/scaffold";
import type { BetterAuthOptions } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { parseAnswers } from "../src/answers";
import anbaseModule from "../src/modules/anbase";
import authModule from "../src/modules/auth";
import { rateLimitScaleEnvCheck } from "../src/modules/auth/rate-limit-scale";
import { resolveAuthSchemaNames } from "../src/modules/auth/schema-names-plan";
import { resolveSecurity } from "../src/modules/auth/security";
import { authSecuritySource } from "../src/modules/auth/security-source";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import { createRuntime, type Runtime } from "./auth-runtime-harness";

const REPO = join(import.meta.dir, "../../..");
const FIXTURES = join(import.meta.dir, "fixtures/auth-rate-limit-scale-off");
const SCALE_ENV = "AUTH_RATE_LIMIT_SCALE";
const RULES = "/sign-in/magic-link=600:5,/email-otp/*=off";
const RULE_ANSWERS = {
  rateLimitWindowSeconds: 60,
  rateLimitMax: 20,
  rateLimitRules: RULES,
};
// anbase comments out a variable it no longer writes, keeping any value set.
const ACTIVE_SCALE_LINE = new RegExp(`^${SCALE_ENV}=`, "m");
const NAMES = resolveAuthSchemaNames({}, "demo");

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function source(answers: Parameters<typeof resolveSecurity>[0]): string {
  return authSecuritySource(resolveSecurity(answers), "@demo", NAMES);
}

describe("with no rateLimitScaleEnv", () => {
  test("auth-security.ts is byte for byte what auth 0.17.0 generated", () => {
    const defaults = readFileSync(join(FIXTURES, "defaults.ts.txt"), "utf8");
    const rules = readFileSync(join(FIXTURES, "rules.ts.txt"), "utf8");
    expect(source({})).toBe(defaults);
    expect(source({ rateLimitScaleEnv: "" })).toBe(defaults);
    expect(source({ ...RULE_ANSWERS, rateLimitScaleMax: 50 })).toBe(rules);
  });
});

describe("the answers", () => {
  test("name a variable and its ceiling", () => {
    expect(
      resolveSecurity({ rateLimitScaleEnv: SCALE_ENV }).rateLimitScale,
    ).toEqual({ env: SCALE_ENV, max: 1000 });
    expect(
      resolveSecurity({ rateLimitScaleEnv: SCALE_ENV, rateLimitScaleMax: 10 })
        .rateLimitScale,
    ).toEqual({ env: SCALE_ENV, max: 10 });
  });

  test("refuse a bad name, a name auth already reads and a ceiling out of range", () => {
    expect(() => resolveSecurity({ rateLimitScaleEnv: "scale" })).toThrow(
      "auth: rateLimitScaleEnv must be empty or an environment variable name",
    );
    expect(() =>
      resolveSecurity({ rateLimitScaleEnv: "AUTH_COOKIE_DOMAIN" }),
    ).toThrow(
      "auth: rateLimitScaleEnv: AUTH_COOKIE_DOMAIN already holds another setting",
    );
    expect(() => resolveSecurity({ rateLimitScaleMax: 0 })).toThrow(
      "auth: rateLimitScaleMax must be an integer from 1 to 100000, not 0.",
    );
    expect(() =>
      parseAnswers(["auth.rateLimitScaleEnv=BETTER_AUTH_SECRET"], [authModule]),
    ).toThrow("BETTER_AUTH_SECRET already holds another setting");
  });

  test.each([
    "NODE_ENV",
    "PORT",
    "LOG_LEVEL",
    "TRUSTED_ORIGINS",
    "DATABASE_URL",
  ])("refuse the project-wide variable %s", (name) => {
    expect(rateLimitScaleEnvCheck(name)).toBeDefined();
  });

  test("refuse a name another applied module already owns, read from the manifest", () => {
    const manifest = newManifest({
      scope: "@demo",
      appName: "demo",
      preset: "full",
    });
    recordModule(manifest, "db", "0.1.0", {
      appRolePasswordEnv: "DB_APP_ROLE_PASSWORD",
    });
    recordModule(manifest, "audit", "0.1.0", { cursorKeyEnv: "AUDIT_CURSOR" });

    expect(
      rateLimitScaleEnvCheck("DB_APP_ROLE_PASSWORD", manifest),
    ).toBeDefined();
    expect(rateLimitScaleEnvCheck("AUDIT_CURSOR", manifest)).toBeDefined();
    expect(
      rateLimitScaleEnvCheck("AUTH_RATE_LIMIT_SCALE", manifest),
    ).toBeUndefined();
  });

  test("falls back to each module's own default name when its answer is unset", () => {
    const manifest = newManifest({
      scope: "@demo",
      appName: "demo",
      preset: "full",
    });
    recordModule(manifest, "db", "0.1.0", {});
    recordModule(manifest, "audit", "0.1.0", {});

    expect(
      rateLimitScaleEnvCheck("DATABASE_APP_ROLE_PASSWORD", manifest),
    ).toBeDefined();
    expect(rateLimitScaleEnvCheck("AUDIT_CURSOR_KEY", manifest)).toBeDefined();
  });

  test("without a manifest, only this module's own and the fixed names are refused", () => {
    expect(
      rateLimitScaleEnvCheck("DATABASE_APP_ROLE_PASSWORD"),
    ).toBeUndefined();
    expect(rateLimitScaleEnvCheck("AUTH_RATE_LIMIT_SCALE")).toBeUndefined();
  });
});

// The rendered file, its config import stubbed, @anbase/env and zod real.
function scaledProject(): string {
  const dir = tempDir("anbase-auth-scale-");
  const link = (name: string, target: string) => {
    const path = join(dir, "node_modules", name);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  };
  const shared = join(dir, "node_modules/@demo/shared");
  mkdirSync(shared, { recursive: true });
  writeFileSync(
    join(shared, "package.json"),
    JSON.stringify({
      name: "@demo/shared",
      type: "module",
      exports: { "./config": "./config.ts" },
    }),
  );
  writeFileSync(
    join(shared, "config.ts"),
    "export const config = { env: { isProduction: false } };\n",
  );
  link("@anbase/env", join(REPO, "packages/env"));
  const envDir = join(REPO, "packages/env");
  link("zod", dirname(Bun.resolveSync("zod/package.json", envDir)));
  writeFileSync(
    join(dir, "auth-security.ts"),
    source({ ...RULE_ANSWERS, rateLimitScaleEnv: SCALE_ENV }),
  );
  writeFileSync(
    join(dir, "probe.ts"),
    `import { authSecurity } from "./auth-security";
const { window, max, customRules } = authSecurity.rateLimit;
console.log(JSON.stringify({ window, max, customRules }));
`,
  );
  writeFileSync(
    join(dir, "probe-range.ts"),
    `import { scaledRateLimit } from "./auth-security";
const results = [0, 1.5, 1001, 1, 50].map((scale) => {
  try {
    scaledRateLimit(scale);
    return { scale, threw: false };
  } catch (error) {
    return { scale, threw: true, name: error?.constructor?.name };
  }
});
console.log(JSON.stringify(results));
`,
  );
  return dir;
}

function probeRange(
  dir: string,
): { scale: number; threw: boolean; name?: string }[] {
  const run = Bun.spawnSync(["bun", "probe-range.ts"], { cwd: dir });
  return JSON.parse(run.stdout.toString());
}

interface Probe {
  readonly exitCode: number;
  readonly limits: unknown;
  readonly stderr: string;
}

function probe(dir: string, scale: string | undefined): Probe {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env[SCALE_ENV];
  if (scale !== undefined) env[SCALE_ENV] = scale;
  const run = Bun.spawnSync(["bun", "probe.ts"], { cwd: dir, env });
  const stdout = run.stdout.toString();
  return {
    exitCode: run.exitCode,
    limits: run.exitCode === 0 ? JSON.parse(stdout) : null,
    stderr: run.stderr.toString(),
  };
}

const UNSCALED = {
  window: 60,
  max: 20,
  customRules: {
    "/sign-in/magic-link": { window: 600, max: 5 },
    "/email-otp/*": false,
  },
};

describe("the variable at startup", () => {
  let dir: string;

  beforeAll(() => {
    dir = scaledProject();
  });

  test("unset, empty or 1: the answers' limits exactly", () => {
    for (const scale of [undefined, "", "1"]) {
      expect({ scale, ...probe(dir, scale) }).toMatchObject({
        scale,
        exitCode: 0,
        limits: UNSCALED,
      });
    }
  });

  test("a whole number multiplies every max and keeps every window", () => {
    expect(probe(dir, "50").limits).toEqual({
      window: 60,
      max: 1000,
      customRules: {
        "/sign-in/magic-link": { window: 600, max: 250 },
        "/email-otp/*": false,
      },
    });
  });

  test("0, a negative, a fraction, past the ceiling or not a number stops startup", () => {
    for (const scale of ["0", "-1", "1.5", "1001", "ten"]) {
      const result = probe(dir, scale);
      expect({ scale, exitCode: result.exitCode }).toEqual({
        scale,
        exitCode: 1,
      });
      expect(result.stderr).toContain(SCALE_ENV);
    }
  });

  test("scaledRateLimit itself throws a RangeError outside 1..max, called directly", () => {
    const results = probeRange(dir);
    expect(results).toEqual([
      { scale: 0, threw: true, name: "RangeError" },
      { scale: 1.5, threw: true, name: "RangeError" },
      { scale: 1001, threw: true, name: "RangeError" },
      { scale: 1, threw: false },
      { scale: 50, threw: false },
    ]);
  });
});

async function renderAuth(
  answers: Record<string, unknown>,
  recorded?: Record<string, unknown>,
): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: tempDir("anbase-auth-scale-render-"),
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
  await clientModule.apply(ctx, {});
  recordModule(ctx.manifest, "client", clientModule.version, {});
  if (recorded !== undefined) {
    await authModule.apply(ctx, recorded);
    recordModule(ctx.manifest, "auth", authModule.version, recorded);
  }
  await authModule.apply(ctx, answers);
  return ctx;
}

const ENV_EXAMPLE = ".env.example";

describe(".env.example", () => {
  test("lists the variable only while the answer names it", async () => {
    const off = await (await renderAuth({})).read(ENV_EXAMPLE);
    expect(off).not.toContain(SCALE_ENV);
    const onCtx = await renderAuth({ rateLimitScaleEnv: SCALE_ENV });
    const on = await onCtx.read(ENV_EXAMPLE);
    expect(on).toContain(`${SCALE_ENV}=`);
  });

  test("a renamed or cleared answer drops the variable it named before", async () => {
    const recorded = { rateLimitScaleEnv: SCALE_ENV };
    const renamedCtx = await renderAuth(
      { rateLimitScaleEnv: "LOAD_TEST_SCALE" },
      recorded,
    );
    const renamed = await renamedCtx.read(ENV_EXAMPLE);
    expect(renamed).toContain("LOAD_TEST_SCALE=");
    expect(renamed).toContain(`# ${SCALE_ENV}=`);
    expect(renamed).not.toMatch(ACTIVE_SCALE_LINE);
    const clearedCtx = await renderAuth({}, recorded);
    const cleared = await clearedCtx.read(ENV_EXAMPLE);
    expect(cleared).not.toMatch(ACTIVE_SCALE_LINE);
  });

  test("removing auth drops the variable", async () => {
    const answers = { rateLimitScaleEnv: SCALE_ENV };
    const ctx = await renderAuth(answers);
    await authModule.revert?.(ctx, answers);
    expect(await ctx.read(ENV_EXAMPLE)).not.toMatch(ACTIVE_SCALE_LINE);
  });
});

describe("the scaled limits in better-auth", () => {
  let runtime: Runtime;
  const PATH = "/email-otp/send-verification-otp";

  beforeAll(async () => {
    process.env[SCALE_ENV] = "2";
    runtime = await createRuntime(
      {
        methods: ["emailCode"],
        rateLimitStorage: "memory",
        rateLimitRules: `${PATH}=60:2`,
        rateLimitScaleEnv: SCALE_ENV,
      },
      async (importLib) => {
        const security = await importLib("auth-security.ts");
        const options: Partial<BetterAuthOptions> = {
          plugins: [emailOTP({ sendVerificationOTP: async () => {} })],
        };
        const authSecurity = security.authSecurity;
        if (typeof authSecurity === "object" && authSecurity !== null) {
          Object.assign(options, authSecurity);
        }
        return options;
      },
    );
  });

  afterAll(() => {
    delete process.env[SCALE_ENV];
    runtime.cleanup();
  });

  test("a rule of 2 per minute admits 4 at scale 2, then answers 429", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reply = await runtime.post(PATH, {
        email: "burst@example.com",
        type: "sign-in",
      });
      statuses.push(reply.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 429]);
  });
});
