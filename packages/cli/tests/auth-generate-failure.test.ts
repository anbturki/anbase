import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  ExecError,
  type Module,
  ModuleApplyError,
  ModuleHookError,
  ModuleRevertError,
  run,
  type UpgradeExec,
  UpgradeHookError,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { initOutcome } from "../src/commands/init";
import { CLI_ERROR_CODE } from "../src/contract/codes";
import { errorCodeOf, toCliError } from "../src/contract/error-map";
import { cliErrorHint } from "../src/contract/hints";
import { modulesByIds } from "../src/discovery";
import {
  AuthGenerateError,
  runAuthGenerate,
} from "../src/modules/auth/auth-cli";
import { AUTH_CLI_SPEC } from "./auth-cli-command";

const JSON_IO = { json: true };
const OK = { stdout: "", stderr: "", exitCode: 0 };
const AUTH_HINT = cliErrorHint(CLI_ERROR_CODE.AUTH_GENERATE_FAILED);

function authGenerateError(): AuthGenerateError {
  const args = [AUTH_CLI_SPEC, "generate"];
  const failed = new ExecError("Command failed", "bunx", args, 1, "", "");
  return new AuthGenerateError([{ spec: AUTH_CLI_SPEC, error: failed }]);
}

describe("which code a wrapped auth generate failure reports", () => {
  test("a failed revert stays a failed revert", () => {
    const err = new ModuleRevertError("auth", "0", authGenerateError());
    expect(errorCodeOf(err)).toBe(CLI_ERROR_CODE.MODULE_REVERT_FAILED);
  });

  test("a failed sibling hook stays a failed hook", () => {
    const err = new ModuleHookError(
      "auth",
      "email",
      "onSiblingApplied",
      authGenerateError(),
    );
    expect(errorCodeOf(err)).toBe(CLI_ERROR_CODE.MODULE_HOOK_FAILED);
  });

  test("only one level inside an apply or upgrade hook", () => {
    const nested = new ModuleApplyError(
      "auth",
      "0",
      new ModuleRevertError("auth", "0", authGenerateError()),
    );
    expect(errorCodeOf(nested)).toBe(CLI_ERROR_CODE.MODULE_APPLY_FAILED);
    const upgraded = new UpgradeHookError("auth", authGenerateError());
    expect(errorCodeOf(upgraded)).toBe(CLI_ERROR_CODE.AUTH_GENERATE_FAILED);
  });
});

describe("init, add and upgrade carry one hint for AUTH_GENERATE_FAILED", () => {
  let dir: string;

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "anbase-auth-generate-")));
    spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "error").mockImplementation(() => {});
    spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  test("upgrade's hint is the code's own", () => {
    const failure = toCliError(
      new UpgradeHookError("auth", authGenerateError()),
    );
    expect(failure.code).toBe(CLI_ERROR_CODE.AUTH_GENERATE_FAILED);
    expect(failure.hint).toBe(AUTH_HINT);
  });

  test("init", async () => {
    const outcome = await initOutcome(
      {
        appName: "app",
        preset: "empty",
        scope: undefined,
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        exec: async () => {
          throw authGenerateError();
        },
      },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.AUTH_GENERATE_FAILED);
    expect(outcome.failure?.hint).toBe(AUTH_HINT);
  });

  test("add", async () => {
    const offline: UpgradeExec = async () => OK;
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      log: createLogger({ quiet: true }),
      exec: offline,
    });
    await run(ctx, modulesByIds(["base"]));
    const generating: Module = {
      id: "generating",
      name: "generating",
      description: "runs auth generate",
      category: "devops",
      version: "0.1.0",
      apply: async (applyCtx) => {
        await runAuthGenerate(applyCtx, "auth.ts", "schema.ts");
      },
    };
    const outcome = await addCommand(
      {
        moduleId: generating.id,
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        modules: [...modulesByIds(["base"]), generating],
        exec: async (cmd, args) => {
          throw new ExecError("Command failed", cmd, args, 1, "", "");
        },
      },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.AUTH_GENERATE_FAILED);
    expect(outcome.failure?.hint).toBe(AUTH_HINT);
  });
});
