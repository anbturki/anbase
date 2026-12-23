import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { DEFAULT_API_KEY_VERIFIER } from "@anbase/auth";
import {
  type Ctx,
  createCtx,
  createLogger,
  recordModule,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import {
  defaultApiKeyPrefix,
  resolveApiKeys,
} from "../src/modules/auth/answers";
import { AUTH_DEFAULTS } from "../src/modules/auth/defaults";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import { anbaseSpec } from "../src/versions";

const KEYS_PATH = "apps/backend/src/lib/auth-api-keys.ts";
const VERIFIER_PATH = "apps/backend/src/lib/api-key-verifier.ts";
const AUTH_PATH = "apps/backend/src/lib/auth.ts";
const CLIENT_PATH = "apps/client/src/lib/auth-client.ts";

const ON = { apiKeys: true } as const;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-keys-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function applyAuth(answers: AuthAnswers, appName = "demo"): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName,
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
  await clientModule.apply(ctx, { sameOriginApiProxy: false });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: false,
  });
  await authModule.apply(ctx, answers);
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

describe("API key answers", () => {
  test("the prefix defaults to the app name, cleaned to a key prefix", () => {
    expect(defaultApiKeyPrefix("demo")).toBe("demo_");
    expect(defaultApiKeyPrefix("My-App 2")).toBe("myapp2_");
    expect(defaultApiKeyPrefix("42crew")).toBe("crew_");
    expect(defaultApiKeyPrefix("---")).toBe("key_");
    expect(defaultApiKeyPrefix("a-very-long-application-name")).toBe(
      "averylongapplica_",
    );
  });

  test("defaults: user-owned keys, no scopes, a 365-day cap, a 5-minute throttle", () => {
    expect(resolveApiKeys({}, "demo")).toBeNull();
    expect(resolveApiKeys(ON, "demo")).toEqual({
      prefix: "demo_",
      scopes: [],
      defaultScopes: [],
      orgScoped: false,
      orgBinding: "organization",
      maxExpiryDays: 365,
      lastUsedThrottleSeconds: 300,
    });
  });

  test("apiKeyOrgScoped follows organizations, and needs them", () => {
    expect(
      resolveApiKeys({ ...ON, organizations: true }, "demo")?.orgScoped,
    ).toBe(true);
    expect(
      resolveApiKeys(
        { ...ON, organizations: true, apiKeyOrgScoped: false },
        "demo",
      )?.orgScoped,
    ).toBe(false);
    expect(() =>
      resolveApiKeys({ ...ON, apiKeyOrgScoped: true }, "demo"),
    ).toThrow("apiKeyOrgScoped needs organizations=true");
  });

  test("--answer validates the prefix, scopes and limits", () => {
    const modules = modulesByIds(["auth"]);
    expect(() => parseAnswers(["auth.apiKeyPrefix=Acme_"], modules)).toThrow(
      'ending in "_"',
    );
    expect(() => parseAnswers(["auth.apiKeyPrefix=acme"], modules)).toThrow(
      'ending in "_"',
    );
    expect(() => parseAnswers(["auth.apiKeyScopes=Read"], modules)).toThrow(
      "comma-separated list of scopes",
    );
    expect(() =>
      parseAnswers(["auth.apiKeyMaxExpiryDays=400"], modules),
    ).toThrow("integer from 1 to 366");
    expect(
      parseAnswers(["auth.apiKeyScopes=projects:read,projects:write"], modules),
    ).toEqual({ auth: { apiKeyScopes: "projects:read,projects:write" } });
  });
});

describe("API keys on", () => {
  test("auth.ts spreads the key plugins; every unsafe default is overridden", async () => {
    const ctx = await applyAuth(ON);
    const config = await ctx.read(AUTH_PATH);
    expect(config).toContain(
      'import { apiKeyPlugins } from "./auth-api-keys";',
    );
    expect(config).toContain(
      "    ...apiKeyPlugins,\n    ...appAuth.plugins,\n  ],",
    );

    const keys = await ctx.read(KEYS_PATH);
    expect(keys).toContain('createApiKeyFormat({ prefix: "demo_" })');
    expect(keys).toContain(
      "customKeyGenerator: async () => API_KEY_FORMAT.generate(),",
    );
    expect(keys).toContain("disableKeyHashing: false,");
    expect(keys).toContain("enableSessionForAPIKeys: false,");
    expect(keys).toContain("rateLimit: { enabled: false },");
    expect(keys).toContain(
      "defaultExpiresIn: MAX_EXPIRY_DAYS * SECONDS_PER_DAY,\n    maxExpiresIn: MAX_EXPIRY_DAYS,",
    );
    expect(keys).toContain("const MAX_EXPIRY_DAYS = 365;");
    expect(keys).toContain('refuse("An API key must keep an expiry.");');
    expect(keys).toContain('refuse("An API key\'s prefix is fixed.");');
    expect(keys).toContain(
      '{ ...KEY_OPTIONS, configId: API_KEY_CONFIG.user, references: "user" },',
    );
    expect(keys).not.toContain('references: "organization"');
    expect(keys).toContain("export const API_KEY_SCOPES = [] as const;");
    expect(keys).not.toContain("defaultPermissions");
  });

  test("the verifier adapter reads through better-auth and throttles last use", async () => {
    const ctx = await applyAuth(ON);
    const verifier = await ctx.read(VERIFIER_PATH);
    expect(verifier).toContain(
      "export function createApiKeyVerifierAdapter(\n  logger: Logger,\n): ApiKeyVerifierPort {",
    );
    expect(verifier).toContain('import type { Logger } from "@anbase/logger";');
    expect(verifier).not.toContain("createLogger");
    expect(verifier).toContain("const LAST_USED_THROTTLE_MS = 300000;");
    expect(verifier).toContain("hash: defaultKeyHasher,");
    expect(verifier).toContain("model: API_KEY_TABLE_NAME,");
    expect(verifier).toContain("update: { lastRequest: at },");
    expect(verifier).toContain(
      'logger.warn({ err: error }, "api key last-used write failed")',
    );
    expect(verifier).not.toContain("console.");
  });

  test("both workspaces install @better-auth/api-key at better-auth's range", async () => {
    const ctx = await applyAuth(ON);
    expect(added(ctx)).toEqual(
      expect.arrayContaining([
        `apps/backend: ${anbaseSpec("@anbase/auth")}`,
        "apps/backend: @better-auth/api-key@^1.7.7",
        "apps/client: @better-auth/api-key@^1.7.7",
      ]),
    );
    const client = await ctx.read(CLIENT_PATH);
    expect(client).toContain(
      'import { apiKeyClient } from "@better-auth/api-key/client";',
    );
    expect(client).toContain(
      "plugins: [emailOTPClient(), magicLinkClient(), apiKeyClient(), ...appAuthClient.plugins]",
    );
  });

  test("a key made without scopes carries none unless apiKeyDefaultScopes names some", async () => {
    const least = await applyAuth({
      ...ON,
      apiKeyScopes: "projects:read,projects:write",
    });
    const keys = await least.read(KEYS_PATH);
    expect(keys).toContain(
      'export const API_KEY_SCOPES = ["projects:read", "projects:write"] as const;',
    );
    expect(keys).toContain(
      "export const API_KEY_DEFAULT_SCOPES = [] as const satisfies readonly ApiKeyScope[];",
    );
    expect(keys).not.toContain("defaultPermissions");

    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
    const read = await applyAuth({
      ...ON,
      apiKeyScopes: "projects:read,projects:write",
      apiKeyDefaultScopes: "projects:read",
    });
    const readKeys = await read.read(KEYS_PATH);
    expect(readKeys).toContain(
      'export const API_KEY_DEFAULT_SCOPES = ["projects:read"] as const satisfies readonly ApiKeyScope[];',
    );
    expect(readKeys).toContain(
      "[API_KEY_SCOPE_STATEMENT]: [...API_KEY_DEFAULT_SCOPES],",
    );
  });

  test("apiKeyDefaultScopes must be among apiKeyScopes", () => {
    expect(() =>
      resolveApiKeys(
        { ...ON, apiKeyScopes: "read", apiKeyDefaultScopes: "write" },
        "demo",
      ),
    ).toThrow("auth: apiKeyDefaultScopes write not in apiKeyScopes (read).");
  });

  test("the throttle default agrees with @anbase/auth's DEFAULT_API_KEY_VERIFIER", () => {
    expect(AUTH_DEFAULTS.apiKeyLastUsedThrottleSeconds * 1000).toBe(
      DEFAULT_API_KEY_VERIFIER.lastUsedThrottleMs,
    );
  });

  test("organizations add organization-owned keys", async () => {
    const ctx = await applyAuth({ ...ON, organizations: true });
    const keys = await ctx.read(KEYS_PATH);
    expect(keys).toContain(
      '      configId: API_KEY_CONFIG.organization,\n      references: "organization",',
    );
    const config = await ctx.read(AUTH_PATH);
    expect(config).toContain(
      "    ...organizationPlugins,\n    ...apiKeyPlugins,\n    ...appAuth.plugins,\n  ],",
    );
    expect(await ctx.read(CLIENT_PATH)).toContain(
      "organizationClient(appAuthClient.organization), apiKeyClient(), ...appAuthClient.plugins]",
    );
  });

  test("the answers change the prefix, cap and throttle", async () => {
    const ctx = await applyAuth({
      ...ON,
      apiKeyPrefix: "acme_",
      apiKeyMaxExpiryDays: 90,
      apiKeyLastUsedThrottleSeconds: 0,
    });
    expect(await ctx.read(KEYS_PATH)).toContain(
      'createApiKeyFormat({ prefix: "acme_" })',
    );
    expect(await ctx.read(KEYS_PATH)).toContain("const MAX_EXPIRY_DAYS = 90;");
    expect(await ctx.read(VERIFIER_PATH)).toContain(
      "const LAST_USED_THROTTLE_MS = 0;",
    );
  });

  test("with password sign-in only, auth.ts gains a plugins list for the keys", async () => {
    const ctx = await applyAuth({ ...ON, methods: ["password"] });
    expect(await ctx.read(AUTH_PATH)).toContain(
      "  plugins: [\n    ...apiKeyPlugins,\n    ...appAuth.plugins,\n  ],",
    );
    expect(await ctx.read(CLIENT_PATH)).toContain(
      'import { apiKeyClient } from "@better-auth/api-key/client";\nimport { createAuthClient } from "better-auth/react";',
    );
    expect(await ctx.read(CLIENT_PATH)).toContain(
      "  plugins: [apiKeyClient(), ...appAuthClient.plugins],",
    );
  });

  test("revert removes the key files", async () => {
    const ctx = await applyAuth(ON);
    await authModule.revert?.(ctx, ON);
    expect(await ctx.exists(KEYS_PATH)).toBe(false);
    expect(await ctx.exists(VERIFIER_PATH)).toBe(false);
  });
});
