import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  createCtx,
  createLogger,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules } from "../src/discovery";
import emailModule from "../src/modules/email";
import { outcomeExit } from "../src/results/command-io";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const offline: UpgradeExec = async () => OK;
const IDS = ["base", "anbase", "shared", "db", "backend", "email"];
const APP = "apps/backend/src/lib/email-app.ts";

let dir: string;
let stdout: ReturnType<typeof spyOn<NodeJS.WriteStream, "write">>;
let stderr: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-email-extension-cli-"));
  stdout = spyOn(process.stdout, "write").mockImplementation(() => true);
  stderr = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  stdout.mockRestore();
  stderr.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

function printed(): string {
  const out = stdout.mock.calls.map((call) => String(call[0]));
  const err = stderr.mock.calls.map((call) => call.map(String).join(" "));
  return [...out, ...err].join("\n");
}

function tree(): Record<string, string> {
  const files: Record<string, string> = {};
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = readFileSync(path, "utf8");
  }
  return files;
}

async function initWithDefaults(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: offline,
  });
  const modules = listBuiltInModules().filter((m) => IDS.includes(m.id));
  await run(ctx, modules, { answers: withDefaultAnswers(modules, {}) });
}

describe("anbase add email --force with a changed extension export", () => {
  test("refuses before anything is written when the edited seed lacks the new export", async () => {
    await initWithDefaults();
    const seed = join(dir, APP);
    writeFileSync(seed, `${readFileSync(seed, "utf8")}// edited\n`);
    const before = tree();

    const exit = await addCommand({
      moduleId: "email",
      yes: true,
      force: true,
      cwd: dir,
      answers: ["email.extensionExport=mailHooks"],
      modules: listBuiltInModules(),
      exec: offline,
    }).then(outcomeExit);

    expect(exit).toBe(1);
    expect(printed()).toContain(`${APP} does not export it`);
    expect(tree()).toEqual(before);
  });
});

const noFormat = async () => {};

function upgrade(apply: boolean, answers: string[]) {
  return upgradeCommand({
    moduleIds: ["email"],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: offline,
  }).then(outcomeExit);
}

describe("anbase upgrade email with a changed extension export", () => {
  test("refuses, dry run and --apply, when the edited seed lacks the new export", async () => {
    await initWithDefaults();
    const seed = join(dir, APP);
    writeFileSync(seed, `${readFileSync(seed, "utf8")}// edited\n`);
    const before = tree();

    expect(await upgrade(false, ["email.extensionExport=renamed"])).toBe(1);
    expect(await upgrade(true, ["email.extensionExport=renamed"])).toBe(1);
    expect(printed()).toContain(`${APP} does not export it`);
    expect(tree()).toEqual(before);
  });

  test("upgrade.plan checks against the answers recorded before the upgrade", async () => {
    await initWithDefaults();
    const seed = join(dir, APP);
    writeFileSync(seed, `${readFileSync(seed, "utf8")}// edited\n`);
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
      exec: offline,
    });
    const plan = emailModule.upgrade?.plan;
    if (plan === undefined) throw new Error("email has no upgrade.plan");

    await expect(
      plan(
        ctx,
        { extensionExport: "renamed" },
        { extensionFile: "email-app", extensionExport: "appEmail" },
      ),
    ).rejects.toThrow(`${APP} does not export it`);
    expect(
      await plan(
        ctx,
        { extensionExport: "appEmail" },
        { extensionFile: "email-app", extensionExport: "appEmail" },
      ),
    ).toEqual([]);
  });
});
