import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exec } from "../src/exec";
import { currentExecSignal, withExecSignal } from "../src/exec-signal";

const ABORT_AFTER_MS = 200;
const PROMPT_MS = 5_000;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("withExecSignal", () => {
  test("kills a command started inside it when the signal aborts", async () => {
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(), ABORT_AFTER_MS);
    const run = withExecSignal(controller.signal, () =>
      exec("sleep", ["30"], { silent: true }),
    );
    await expect(run).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(PROMPT_MS);
  });

  test("kills the command's children too, so a grandchild holding the pipe neither stalls it nor survives", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anbase-exec-signal-"));
    const pidFile = join(dir, "grandchild.pid");
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(), ABORT_AFTER_MS);
    const run = withExecSignal(controller.signal, () =>
      exec("sh", ["-c", `sleep 30 & echo $! > ${pidFile}; wait`], {
        silent: true,
      }),
    );
    await expect(run).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(PROMPT_MS);
    expect(existsSync(pidFile)).toBe(true);
    const grandchild = Number(readFileSync(pidFile, "utf8").trim());
    await Bun.sleep(ABORT_AFTER_MS);
    expect(isRunning(grandchild)).toBe(false);
  });

  test("sets no signal outside a call", () => {
    expect(currentExecSignal()).toBeUndefined();
  });
});
