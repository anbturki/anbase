import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createProjectView } from "../src/ctx";
import { dryRunModules } from "../src/dry-run";
import type { Logger } from "../src/log";
import { newManifest, writeManifest } from "../src/manifest";
import type { Module } from "../src/module";
import { OWNERSHIP_MODE } from "../src/ownership";
import {
  InvalidWarningCodeError,
  type ModuleWarning,
  SCAFFOLD_WARNING_CODE,
} from "../src/warnings";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-warnings-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const STEP: ModuleWarning = {
  code: "EXTRA_STEP",
  message: "extra: add the route by hand.",
  hint: "Mount it in routes/index.ts.",
};

function recordingLogger(lines: string[]): Logger {
  const ignore = () => {};
  return {
    info: ignore,
    warn: (message) => lines.push(message),
    error: ignore,
    debug: ignore,
    step: ignore,
  };
}

async function ctxWith(lines: string[], seen: ModuleWarning[] = []) {
  return await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "empty",
    log: recordingLogger(lines),
    onWarning: (warning) => seen.push(warning),
  });
}

describe("ctx.warn", () => {
  test("records the warning, logs its message as before, and tells the sink", async () => {
    const lines: string[] = [];
    const seen: ModuleWarning[] = [];
    const ctx = await ctxWith(lines, seen);
    ctx.warn(STEP);
    expect(ctx.warnings).toEqual([STEP]);
    expect(lines).toEqual([STEP.message]);
    expect(seen).toEqual([STEP]);
  });

  test("a repeat of a code and message is recorded and logged once", async () => {
    const lines: string[] = [];
    const ctx = await ctxWith(lines);
    ctx.warn(STEP);
    ctx.warn({ ...STEP, hint: "another hint" });
    ctx.warn({ ...STEP, code: "OTHER_STEP" });
    expect(ctx.warnings.map((w) => w.code)).toEqual([
      "EXTRA_STEP",
      "OTHER_STEP",
    ]);
    expect(lines).toHaveLength(2);
  });

  test("a code that is not capitals, digits and underscores is refused", async () => {
    const ctx = await ctxWith([]);
    expect(() => ctx.warn({ ...STEP, code: "extra-step" })).toThrow(
      InvalidWarningCodeError,
    );
    expect(() => ctx.warn({ ...STEP, code: "" })).toThrow(
      InvalidWarningCodeError,
    );
    expect(ctx.warnings).toEqual([]);
  });

  test("a project view records warnings the same way", async () => {
    const lines: string[] = [];
    const view = await createProjectView({
      cwd: dir,
      manifest: newManifest({ scope: "@t", appName: "t", preset: "empty" }),
      log: recordingLogger(lines),
    });
    view.warn(STEP);
    expect(view.warnings).toEqual([STEP]);
    expect(lines).toEqual([STEP.message]);
  });

  test("a layout that cannot be applied is a coded warning", async () => {
    const lines: string[] = [];
    const ctx = await createCtx({
      cwd: dir,
      scope: "@t",
      appName: "t",
      preset: "empty",
      log: recordingLogger(lines),
      files: { "a.yaml": { layout: { indent: "\t" } } },
    });
    await ctx.write("a.yaml", "a: 1\n");
    expect(ctx.warnings.map((w) => w.code)).toEqual([
      SCAFFOLD_WARNING_CODE.LAYOUT_NOT_APPLIED,
    ]);
  });

  test("a dry run returns what the modules warned about", async () => {
    await writeManifest(
      dir,
      newManifest({
        scope: "@t",
        appName: "t",
        preset: "empty",
        ownership: OWNERSHIP_MODE.createOnce,
      }),
    );
    const warning: Module = {
      id: "extra",
      name: "extra",
      description: "",
      category: "backend",
      version: "0.1.0",
      async apply(ctx) {
        ctx.warn(STEP);
      },
    };
    const preview = await dryRunModules({
      cwd: dir,
      manifest: newManifest({ scope: "@t", appName: "t", preset: "empty" }),
      modules: [warning],
    });
    expect(preview.warnings).toEqual([STEP]);
  });
});
