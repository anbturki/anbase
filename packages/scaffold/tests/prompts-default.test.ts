import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createPrompts, PROMPT_MODE, type PromptsApi } from "../src";
import { defaultPromptMode } from "../src/prompts";

const PROMPTS_MODULE = join(import.meta.dir, "../src/prompts/index.ts");
const SPAWN_TIMEOUT_MS = 5_000;
const TEST_TIMEOUT_MS = 15_000;

describe("defaultPromptMode", () => {
  test("asks only when stdin and stdout are both terminals", () => {
    expect(defaultPromptMode({ stdinTTY: true, stdoutTTY: true })).toBe(
      PROMPT_MODE.interactive,
    );
    expect(defaultPromptMode({ stdinTTY: false, stdoutTTY: true })).toBe(
      PROMPT_MODE.nonInteractive,
    );
    expect(defaultPromptMode({ stdinTTY: true, stdoutTTY: false })).toBe(
      PROMPT_MODE.nonInteractive,
    );
    expect(defaultPromptMode({ stdinTTY: false, stdoutTTY: false })).toBe(
      PROMPT_MODE.nonInteractive,
    );
  });
});

describe("prompts with no configurePrompts call", () => {
  test(
    "an SDK caller without a terminal gets InputRequiredError instead of a wait on stdin",
    async () => {
      const script = `
      import { prompts } from ${JSON.stringify(PROMPTS_MODULE)};
      try {
        await prompts.text({ message: "Name", flag: "--name" });
        console.error("answered");
      } catch (err) {
        console.error(err.name);
      }
    `;
      // stdin stays an open pipe, the case where an interactive prompt waits forever.
      const child = Bun.spawn([process.execPath, "-e", script], {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
      const timer = setTimeout(() => child.kill(), SPAWN_TIMEOUT_MS);
      const stderr = await new Response(child.stderr).text();
      clearTimeout(timer);
      await child.exited;
      expect(child.signalCode).toBeNull();
      expect(stderr.trim()).toBe("InputRequiredError");
    },
    TEST_TIMEOUT_MS,
  );
});

describe("createCtx prompts", () => {
  let dir = "";
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("the ctx asks through the prompts it was given", async () => {
    dir = mkdtempSync(join(tmpdir(), "anbase-ctx-prompts-"));
    const injected: PromptsApi = createPrompts(PROMPT_MODE.nonInteractive);
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      prompts: injected,
    });
    expect(ctx.prompts).toBe(injected);
  });
});
