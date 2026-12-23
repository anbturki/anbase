import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Answers,
  createCtx,
  createLogger,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { withDefaultAnswers } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { outcomeExit } from "../src/results/command-io";

const MODULES: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "github-actions",
];
const CI = ".github/workflows/ci.yml";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const offline: UpgradeExec = async () => OK;

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-actions-upgrade-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function init(
  answers: Record<string, Answers> = {},
  before: () => Promise<void> = async () => {},
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => OK;
  await before();
  const modules = modulesByIds(MODULES);
  await run(ctx, modules, { answers: withDefaultAnswers(modules, answers) });
}

function upgrade(answers: string[], apply: boolean, keep: string[] = []) {
  return upgradeCommand({
    moduleIds: ["github-actions"],
    apply,
    adopt: [],
    keep,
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

function file(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("anbase upgrade github-actions --answer", () => {
  test("init records every default, so a later upgrade changes nothing", async () => {
    await init();
    const manifest = await readManifest(dir);
    expect(manifest?.modules["github-actions"]?.answers).toMatchObject({
      runner: "ubuntu-24.04",
      branches: "main",
    });
    expect(await upgrade([], false)).toBe(0);
    expect(printed()).toContain(`unchanged     ${CI}`);
    expect(printed()).not.toContain("fast-forward");
  });

  test("a changed runner and a renamed workflow reach the files, and the answers are recorded", async () => {
    await init();
    const answers = [
      "github-actions.runner=ubuntu-22.04",
      "github-actions.workflowNames=ci:checks",
    ];
    expect(await upgrade(answers, false)).toBe(0);
    expect(file(CI)).toContain("runs-on: ubuntu-24.04");

    expect(await upgrade(answers, true)).toBe(0);
    const errors = errorSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errors).toBe("");
    expect(file(".github/workflows/checks.yml")).toContain(
      "runs-on: ubuntu-22.04",
    );
    expect(printed()).toMatch(new RegExp(`delete +${CI} \\(github-actions\\)`));
    expect(existsSync(join(dir, CI))).toBe(false);
    expect(existsSync(join(dir, ".anbase/base", CI))).toBe(false);
    const manifest = await readManifest(dir);
    expect(manifest?.files[CI]).toBeUndefined();
    expect(manifest?.modules["github-actions"]?.answers?.runner).toBe(
      "ubuntu-22.04",
    );
  });

  test("a setup script among the workflows is refused before anything is written", async () => {
    await init();
    const before = file(CI);
    await expect(
      upgrade(["github-actions.setupScript=.github/workflows/setup"], true),
    ).resolves.not.toBe(0);
    expect(file(CI)).toBe(before);
  });

  test("a workflow the project already had at a generated path survives add and upgrade", async () => {
    const ours = "name: ours\n";
    await init({}, async () => {
      mkdirSync(join(dir, ".github/workflows"), { recursive: true });
      writeFileSync(join(dir, CI), ours);
    });
    expect(file(CI)).toBe(ours);
    expect(await upgrade([], true)).toBe(0);
    expect(file(CI)).toBe(ours);
    expect(printed()).toContain(`drift         ${CI}`);
  });
});

describe("workflows no longer generated", () => {
  const RENAME = ["github-actions.workflowNames=ci:checks"];
  const OLD = ".github/workflows/retired.yml";

  /** A workflow an older template wrote, as an older CLI left it: owned, with its base. */
  function writtenByOlderTemplate(path: string): void {
    const manifestPath = join(dir, ".anbase/manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.files[path] = { module: "github-actions", kind: "owned" };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    for (const root of [dir, join(dir, ".anbase/base")]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), "name: retired\n");
    }
  }

  test("one a template change dropped is deleted while unedited", async () => {
    await init();
    writtenByOlderTemplate(OLD);

    expect(await upgrade([], true)).toBe(0);
    expect(existsSync(join(dir, OLD))).toBe(false);
    expect((await readManifest(dir))?.files[OLD]).toBeUndefined();
  });

  test("--keep leaves a dropped workflow as the project's own file", async () => {
    await init();
    expect(await upgrade(RENAME, true, [CI])).toBe(0);
    expect(existsSync(join(dir, CI))).toBe(true);
    expect((await readManifest(dir))?.files[CI]).toBeUndefined();
    expect(printed()).toMatch(new RegExp(`kept +${CI}`));
  });

  test("--keep of a workflow already deleted is a no-op with a line", async () => {
    await init();
    rmSync(join(dir, CI));
    expect(await upgrade(RENAME, false, [CI])).toBe(0);
    expect(printed()).toContain(`--keep ${CI}: nothing to do`);
  });

  test("a workflow that cannot be deleted exits 1 with the rest written", async () => {
    await init();
    const locked = ".github/locked/retired.yml";
    writtenByOlderTemplate(locked);
    chmodSync(join(dir, ".github/locked"), 0o555);
    try {
      expect(await upgrade(RENAME, true)).toBe(1);
    } finally {
      chmodSync(join(dir, ".github/locked"), 0o755);
    }
    const errors = errorSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errors).toContain(
      "Could not delete files anbase no longer generates",
    );
    expect(existsSync(join(dir, locked))).toBe(true);
    expect(existsSync(join(dir, ".github/workflows/checks.yml"))).toBe(true);
    const manifest = await readManifest(dir);
    expect(manifest?.files[locked]?.module).toBe("github-actions");
    expect(manifest?.files[CI]).toBeUndefined();
  });
});
