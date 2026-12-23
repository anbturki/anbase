import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  InputRequiredError,
  PROMPT_MODE,
  PromptCancelledError,
} from "@anbase/scaffold";
import { EXIT_CODES } from "../src/contract/codes";
import { toCliError } from "../src/contract/error-map";
import {
  confirmedByYes,
  isCiEnv,
  promptModeOf,
  YES_FLAG,
} from "../src/contract/prompt-mode";

const CLI = join(import.meta.dir, "../src/index.ts");
const HANG_LIMIT_MS = 15_000;

const AT_TERMINAL = {
  stdinTTY: true,
  stdoutTTY: true,
  json: false,
  noInput: false,
  yes: false,
  ci: false,
};

describe("an unanswered question maps to INPUT_REQUIRED", () => {
  test("exit 2, the flag in missing and param, the usage line in next", () => {
    const error = toCliError(
      new InputRequiredError({
        prompt: "Pick a preset",
        flag: "--preset",
        choices: ["empty", "api"],
        usage: "anbase init <app-name> --preset <id> --yes",
      }),
    );
    expect(error).toMatchObject({
      code: "INPUT_REQUIRED",
      exit: EXIT_CODES.usage,
      param: "--preset",
      missing: [{ flag: "--preset", choices: ["empty", "api"] }],
      next: [
        {
          command: "anbase init <app-name> --preset <id> --yes",
          when: "to answer it without a prompt",
        },
      ],
    });
    expect(error.hint).toContain("missing");
  });

  test("a question naming no flag carries no missing entry", () => {
    const error = toCliError(new InputRequiredError({ prompt: "Go?" }));
    expect(error.code).toBe("INPUT_REQUIRED");
    expect(error.missing).toBeUndefined();
    expect(error.next).toBeUndefined();
  });
});

describe("a cancelled prompt maps to CANCELLED", () => {
  test("exit 130 with clack's message", () => {
    expect(toCliError(new PromptCancelledError())).toMatchObject({
      code: "CANCELLED",
      exit: EXIT_CODES.cancelled,
      message: "Cancelled.",
    });
  });
});

describe("prompt mode", () => {
  test("interactive only at a terminal with nobody opting out", () => {
    expect(promptModeOf(AT_TERMINAL)).toBe(PROMPT_MODE.interactive);
    for (const optOut of ["json", "noInput", "yes", "ci"] as const) {
      expect(promptModeOf({ ...AT_TERMINAL, [optOut]: true })).toBe(
        PROMPT_MODE.nonInteractive,
      );
    }
    expect(promptModeOf({ ...AT_TERMINAL, stdinTTY: false })).toBe(
      PROMPT_MODE.nonInteractive,
    );
    expect(promptModeOf({ ...AT_TERMINAL, stdoutTTY: false })).toBe(
      PROMPT_MODE.nonInteractive,
    );
  });

  test("CI counts when set to anything but empty or false", () => {
    expect(isCiEnv({ CI: "true" })).toBe(true);
    expect(isCiEnv({ CI: "1" })).toBe(true);
    expect(isCiEnv({ CI: "false" })).toBe(false);
    expect(isCiEnv({ CI: "" })).toBe(false);
    expect(isCiEnv({})).toBe(false);
  });

  test("a confirm before writes requires --yes, with no unattended answer", () => {
    expect(confirmedByYes("anbase add extra --yes", "/project")).toEqual({
      flag: YES_FLAG,
      usage: "anbase add extra --yes",
      cwd: "/project",
    });
    expect(YES_FLAG).toBe("--yes");
  });
});

describe("no terminal", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-prompts-"));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  // Passes only once main() calls configurePrompts(promptModeOf(...)).
  test(
    "anbase init with stdin </dev/null exits 2 with INPUT_REQUIRED instead of hanging",
    async () => {
      const proc = Bun.spawn(["bun", CLI, "init"], {
        cwd: dir,
        stdin: Bun.file("/dev/null"),
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env, CI: "" },
        timeout: HANG_LIMIT_MS,
      });
      const [stderr, exit] = await Promise.all([
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      expect(exit).toBe(EXIT_CODES.usage);
      expect(stderr).toContain('"App name" needs an answer');
      expect(stderr).toContain("Pass <app-name>.");
      expect(readdirSync(dir)).toEqual([]);
    },
    HANG_LIMIT_MS + 5_000,
  );
});
