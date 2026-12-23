import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, type Logger } from "@anbase/scaffold";
import {
  API_KEY_PACKAGE,
  AUTH_MODULE_EXTERNAL_PACKAGES,
  BETTER_AUTH_PACKAGE,
  betterAuthSpec,
  CIMD_PACKAGE,
  externalRange,
  MCP_PACKAGE,
  OAUTH_PROVIDER_PACKAGE,
  PASSKEY_PACKAGE,
} from "../src/modules/auth/better-auth";
import {
  LOCKSTEP_PLUGINS,
  lockstepMismatches,
  lockstepSpec,
} from "../src/modules/auth/better-auth-lockstep";
import { renderAuth } from "./auth-mcp-render";

const BACKEND = "apps/backend";
let dir: string;
let warnings: string[] = [];

const recordingLog: Logger = {
  info: () => undefined,
  warn: (message) => warnings.push(message),
  error: () => undefined,
  debug: () => undefined,
  step: () => undefined,
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-lockstep-"));
  warnings = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function install(root: string, name: string, version: string): void {
  const path = join(root, "node_modules", name);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "package.json"), JSON.stringify({ name, version }));
}

function ctxAt(cwd: string) {
  return createCtx({
    cwd,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: recordingLog,
  });
}

function adds(ctx: { recorded: readonly { args: readonly string[] }[] }) {
  return ctx.recorded
    .filter((command) => command.args[0] === "add")
    .flatMap((command) => command.args.slice(1));
}

describe("better-auth plugins in lockstep", () => {
  test("every plugin's evaluated range comes from AUTH_MODULE_EXTERNAL_PACKAGES", () => {
    expect(LOCKSTEP_PLUGINS).toEqual([
      API_KEY_PACKAGE,
      MCP_PACKAGE,
      OAUTH_PROVIDER_PACKAGE,
      CIMD_PACKAGE,
      PASSKEY_PACKAGE,
    ]);
    expect(externalRange(API_KEY_PACKAGE)).toBe(
      externalRange(BETTER_AUTH_PACKAGE),
    );
    expect(betterAuthSpec()).toBe(
      `${BETTER_AUTH_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`,
    );
  });

  // better-auth below 1.7.7 lets OAuth state redeem as a plain-stored magic
  // link (GHSA-965c-763c-88jm); auth.tokenStorage=plain generates exactly that.
  test.each(
    AUTH_MODULE_EXTERNAL_PACKAGES.map(({ name, range }) => [name, range]),
  )("%s never installs below the fixed 1.7.7", (_name, range) => {
    expect(Bun.semver.satisfies("1.7.6", range)).toBe(false);
    expect(Bun.semver.satisfies("1.7.7", range)).toBe(true);
  });

  test("with nothing installed, a plugin installs at its evaluated range", async () => {
    const ctx = await ctxAt(dir);
    for (const plugin of LOCKSTEP_PLUGINS) {
      expect(await lockstepSpec(ctx, BACKEND, plugin)).toBe(
        `${plugin}@${externalRange(plugin)}`,
      );
    }
  });

  test("inside the evaluated range, every plugin installs at exactly better-auth's version", async () => {
    install(join(dir, BACKEND), BETTER_AUTH_PACKAGE, "1.7.7");
    const ctx = await ctxAt(dir);
    for (const plugin of LOCKSTEP_PLUGINS) {
      expect(await lockstepSpec(ctx, BACKEND, plugin)).toBe(`${plugin}@1.7.7`);
    }
    expect(warnings).toEqual([]);
  });

  test("a hoisted better-auth at the root counts too", async () => {
    install(dir, BETTER_AUTH_PACKAGE, "1.7.8");
    const ctx = await ctxAt(dir);
    expect(await lockstepSpec(ctx, BACKEND, API_KEY_PACKAGE)).toBe(
      `${API_KEY_PACKAGE}@1.7.8`,
    );
  });

  test("outside the evaluated range, the range is installed with a warning, never the unevaluated version", async () => {
    install(join(dir, BACKEND), BETTER_AUTH_PACKAGE, "1.6.9");
    const ctx = await ctxAt(dir);
    expect(await lockstepSpec(ctx, BACKEND, PASSKEY_PACKAGE)).toBe(
      `${PASSKEY_PACKAGE}@${externalRange(PASSKEY_PACKAGE)}`,
    );
    expect(warnings).toEqual([
      `auth: apps/backend has better-auth 1.6.9, outside the range @better-auth/passkey was evaluated for (${externalRange(PASSKEY_PACKAGE)}), so @better-auth/passkey@${externalRange(PASSKEY_PACKAGE)} is installed instead of 1.6.9; move better-auth into ${externalRange(PASSKEY_PACKAGE)} (bun add better-auth@${externalRange(PASSKEY_PACKAGE)} in apps/backend).`,
    ]);
  });

  test("the check names every plugin that differs, with the fix", async () => {
    install(join(dir, BACKEND), BETTER_AUTH_PACKAGE, "1.7.8");
    install(join(dir, BACKEND), API_KEY_PACKAGE, "1.7.9");
    install(join(dir, BACKEND), MCP_PACKAGE, "1.7.6");
    install(join(dir, BACKEND), PASSKEY_PACKAGE, "1.7.8");
    const ctx = await ctxAt(dir);
    expect(await lockstepMismatches(ctx, BACKEND)).toEqual([
      "auth: apps/backend has better-auth 1.7.8 and @better-auth/api-key 1.7.9, which must be one version; run bun add @better-auth/api-key@1.7.8 in apps/backend.",
      `auth: apps/backend has better-auth 1.7.8 and @better-auth/mcp 1.7.6, which must be one version; run bun add better-auth@${externalRange(MCP_PACKAGE)} @better-auth/mcp@${externalRange(MCP_PACKAGE)} in apps/backend.`,
    ]);
  });

  test("the auth module installs api-key, the MCP packages and passkey at the installed better-auth's version", async () => {
    const project = join(dir, "project");
    const ctx = await renderAuth(
      project,
      {
        apiKeys: true,
        mcpOAuth: true,
        mcpClientMetadataDocuments: true,
        passkey: true,
      },
      true,
      () => {
        install(join(project, BACKEND), BETTER_AUTH_PACKAGE, "1.7.7");
        install(join(project, "apps/client"), BETTER_AUTH_PACKAGE, "1.7.7");
      },
    );
    const added = adds(ctx);
    for (const plugin of LOCKSTEP_PLUGINS) {
      expect(added).toContain(`${plugin}@1.7.7`);
    }
  });
});
