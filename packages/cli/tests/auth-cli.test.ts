import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  ExecError,
  ModuleApplyError,
  UpgradeHookError,
} from "@anbase/scaffold";
import { toCliError } from "../src/contract/error-map";
import { cliErrorHint } from "../src/contract/hints";
import {
  AuthGenerateError,
  authCliSpec,
  runAuthGenerate,
} from "../src/modules/auth/auth-cli";
import {
  AUTH_CLI_PACKAGE,
  BETTER_AUTH_PACKAGE,
  externalRange,
} from "../src/modules/auth/better-auth";
import { MODULE_WARNING_CODE } from "../src/modules/warnings";

const BACKEND = "apps/backend";
const CONFIG = "apps/backend/src/lib/auth.ts";
const OUTPUT = "packages/db/src/schemas/auth.ts";
const RANGE_SPEC = `${AUTH_CLI_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`;
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-cli-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function install(root: string, version: string): void {
  const path = join(root, "node_modules", BETTER_AUTH_PACKAGE);
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, "package.json"),
    JSON.stringify({ name: BETTER_AUTH_PACKAGE, version }),
  );
}

function ctxAt(cwd: string) {
  return createCtx({
    cwd,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
  });
}

function failingExec(ctx: Ctx): Ctx {
  return {
    ...ctx,
    exec: async (cmd, args) => {
      throw new ExecError("Command failed", cmd, args, 1, "", "");
    },
  };
}

function warningCodes(ctx: Ctx): string[] {
  return ctx.warnings.map((warning) => warning.code);
}

describe("the auth CLI that generates the schema", () => {
  test("runs at the better-auth version the backend has installed", async () => {
    install(join(dir, BACKEND), "1.7.8");
    const ctx = await ctxAt(dir);
    expect(await authCliSpec(ctx)).toBe(`${AUTH_CLI_PACKAGE}@1.7.8`);
    expect(warningCodes(ctx)).toEqual([]);
  });

  test("reads a hoisted better-auth from the root", async () => {
    install(dir, "1.7.7");
    expect(await authCliSpec(await ctxAt(dir))).toBe(
      `${AUTH_CLI_PACKAGE}@1.7.7`,
    );
  });

  test("falls back to the range the module installs, never latest", async () => {
    expect(await authCliSpec(await ctxAt(dir))).toBe(RANGE_SPEC);
  });

  test("a better-auth outside the evaluated range runs the range, with a warning, never that version", async () => {
    install(join(dir, BACKEND), "1.2.3");
    const ctx = await ctxAt(dir);
    expect(await authCliSpec(ctx)).toBe(RANGE_SPEC);
    expect(warningCodes(ctx)).toEqual([
      MODULE_WARNING_CODE.AUTH_CLI_OUT_OF_RANGE,
    ]);
    expect(ctx.warnings[0]?.message).toContain(
      `bun add ${BETTER_AUTH_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`,
    );
  });

  test("records the generate command with the pinned spec", async () => {
    install(join(dir, BACKEND), "1.7.8");
    const ctx = await ctxAt(dir);
    await runAuthGenerate(ctx, CONFIG, OUTPUT);
    expect(ctx.recorded.map((call) => call.args)).toContainEqual([
      `${AUTH_CLI_PACKAGE}@1.7.8`,
      "generate",
      "--config",
      CONFIG,
      "--output",
      OUTPUT,
      "--yes",
    ]);
  });
});

function failingSpecs(ctx: Ctx, specs: readonly string[]): Ctx {
  return {
    ...ctx,
    exec: async (cmd, args, options) => {
      if (specs.includes(args[0] ?? "")) {
        throw new ExecError("Command failed", cmd, args, 1, "", "");
      }
      return await ctx.exec(cmd, args, options);
    },
  };
}

function generatedSpecs(ctx: Ctx): string[] {
  return ctx.recorded.map((call) => call.args[0] ?? "");
}

const PINNED_SPEC = `${AUTH_CLI_PACKAGE}@1.7.8`;

describe("a failed auth generate", () => {
  test("a pinned version the registry does not serve falls back to the range once, with a warning", async () => {
    install(join(dir, BACKEND), "1.7.8");
    const base = await ctxAt(dir);
    const ctx = failingSpecs(base, [PINNED_SPEC]);
    await runAuthGenerate(ctx, CONFIG, OUTPUT);
    expect(generatedSpecs(base)).toEqual([RANGE_SPEC]);
    expect(warningCodes(base)).toEqual([MODULE_WARNING_CODE.AUTH_CLI_FALLBACK]);
    expect(base.warnings[0]?.message).toContain(`bun info ${PINNED_SPEC}`);
  });

  test("a range spec that fails is not tried twice", async () => {
    const ctx = failingExec(await ctxAt(dir));
    const failure = await runAuthGenerate(ctx, CONFIG, OUTPUT).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AuthGenerateError);
    expect((failure as AuthGenerateError).attempts.map((a) => a.spec)).toEqual([
      RANGE_SPEC,
    ]);
  });

  test("throws AuthGenerateError naming both specs it tried, with no command to run by hand", async () => {
    install(join(dir, BACKEND), "1.7.8");
    const ctx = failingExec(await ctxAt(dir));
    const failure = await runAuthGenerate(ctx, CONFIG, OUTPUT).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AuthGenerateError);
    const message = String((failure as Error).message);
    expect(message).toContain(
      `bunx ${PINNED_SPEC} generate (exit 1), then bunx ${RANGE_SPEC} generate (exit 1) failed`,
    );
    expect(message).toContain(`bun info ${RANGE_SPEC}`);
    expect(message).not.toContain("--config");
    expect(warningCodes(ctx)).toEqual([]);
  });

  test("keeps its code and hint through the runner's apply and upgrade wrappers", async () => {
    const ctx = failingExec(await ctxAt(dir));
    const failure = await runAuthGenerate(ctx, CONFIG, OUTPUT).catch(
      (error: unknown) => error,
    );
    const applied = toCliError(new ModuleApplyError("auth", "0", failure));
    const upgraded = toCliError(new UpgradeHookError("auth", failure));
    expect(applied.code).toBe("AUTH_GENERATE_FAILED");
    expect(upgraded.code).toBe("AUTH_GENERATE_FAILED");
    expect(applied.hint).toBe(cliErrorHint("AUTH_GENERATE_FAILED"));
    expect(applied.hint).toContain("already retried");
    expect(applied.message).toContain(`bun info ${RANGE_SPEC}`);
  });

  test("any other error passes through unchanged", async () => {
    const ctx: Ctx = {
      ...(await ctxAt(dir)),
      exec: async () => {
        throw new TypeError("not an exec failure");
      },
    };
    await expect(runAuthGenerate(ctx, CONFIG, OUTPUT)).rejects.toThrow(
      TypeError,
    );
  });
});
