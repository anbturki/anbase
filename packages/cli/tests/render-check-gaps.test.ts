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
  type Answers,
  createCtx,
  createLogger,
  MANIFEST_PATH,
  type Module,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { type AnswerableModule, withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
import { removeCommand } from "../src/commands/remove";
import { listBuiltInModules } from "../src/discovery";
import { outcomeExit } from "../src/results/command-io";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const offline: UpgradeExec = async () => OK;

let dir: string;
let stderr: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-render-check-gaps-"));
  spyOn(process.stdout, "write").mockImplementation(() => true);
  stderr = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function errors(): string {
  return stderr.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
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

async function init(
  modules: readonly AnswerableModule[],
  ids: readonly string[],
  answers: Record<string, Answers> = {},
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: offline,
  });
  const picked = modules.filter((m) => ids.includes(m.id));
  await run(ctx, picked, { answers: withDefaultAnswers(picked, answers) });
}

function editAnswers(id: string, answers: Answers): void {
  const path = join(dir, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.modules[id].answers = {
    ...manifest.modules[id].answers,
    ...answers,
  };
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

function add(
  moduleId: string,
  modules: readonly Module[],
  answers: string[] = [],
) {
  return addCommand({
    moduleId,
    yes: true,
    force: false,
    cwd: dir,
    answers,
    modules,
    exec: offline,
  }).then(outcomeExit);
}

describe("render prechecks", () => {
  test("a sibling answer an observer's hook reads is checked without checkRender", async () => {
    const modules = listBuiltInModules();
    await init(modules, [
      "base",
      "anbase",
      "shared",
      "backend",
      "backend-workers",
      "storage",
    ]);
    editAnswers("storage", { r2Binding: "not valid" });
    const before = tree();

    expect(await add("db", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(errors()).toContain("storage.r2Binding");
    expect(errors()).toContain("Nothing was applied.");
  });

  test("an answer whose check reads the manifest is checked again at each step", async () => {
    const plain = (id: string, requires: string[] = []): AnswerableModule => ({
      id,
      name: id,
      description: id,
      category: "base",
      version: "0.0.1",
      requires,
      answerSpecs: {
        mode: {
          kind: "choice",
          values: ["open", "strict"],
          description: "mode (default: open)",
          default: "open",
        },
      },
      async apply() {},
    });
    const watcher: AnswerableModule = {
      ...plain("watcher"),
      observes: ["first", "second"],
      answerSpecs: {
        level: {
          kind: "text",
          pattern: /^[a-z]+$/,
          format: "a word",
          description: "level (default: loose)",
          default: "loose",
          check: (value, manifest) => {
            const strict = manifest?.modules.second?.answers?.mode === "strict";
            if (strict && value === "loose") {
              return "loose is refused while second.mode is strict";
            }
            return undefined;
          },
        },
      },
    };
    const modules = [
      ...listBuiltInModules(),
      watcher,
      plain("first", ["base"]),
      plain("second", ["first"]),
    ];
    await init(modules, ["base", "watcher"]);
    const before = tree();

    expect(await add("second", modules, ["second.mode=strict"])).toBe(1);

    expect(tree()).toEqual(before);
    expect(errors()).toContain("loose is refused while second.mode is strict");
  });

  test("remove names the module to change or remove when another module refuses", async () => {
    await init(listBuiltInModules(), [
      "base",
      "biome",
      "turborepo",
      "github-actions",
    ]);
    editAnswers("github-actions", { checks: "lint,typecheck,test,build" });

    expect(
      await removeCommand({ moduleId: "turborepo", yes: true, cwd: dir }),
    ).toBe(1);

    expect(errors()).toContain("or remove github-actions first");
    expect(errors()).not.toContain("Fix the recorded answer");
    expect(errors()).toContain("Nothing was changed.");
  });
});
