import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BASE_DIR,
  createCtx,
  createLogger,
  readManifest,
  run,
  writeManifest,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../src/answers";
import { CLI_VERSION } from "../src/cli-version";
import { upgradeCommand } from "../src/commands/upgrade";
import { outcomeExit } from "../src/results/command-io";

const ENV = ".env.example";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-answerless-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

const shared: AnswerableModule = {
  id: "shared",
  name: "shared",
  description: "",
  category: "shared",
  version: "0.1.0",
  answerSpecs: {
    port: {
      kind: "integer",
      min: 1,
      max: 65535,
      description: "port (default: 3901)",
      default: 3901,
    },
  },
  async apply(ctx, answers) {
    const port = String(answers.port ?? 3901);
    await ctx.addEnv({
      API_URL: { description: "api", value: `http://localhost:${port}` },
    });
  },
};

const plain: AnswerableModule = {
  id: "plain",
  name: "plain",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write("plain.txt", "plain\n");
  },
};

/** A project an older CLI wrote: `plain` has no answers entry, and the patched file lost its stored base. */
async function scaffoldOlder(dropAnswers: readonly string[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    cliVersion: CLI_VERSION,
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [shared, plain], {
    answers: { shared: { port: 3901 }, plain: {} },
  });
  const manifest = await readManifest(dir);
  if (!manifest) throw new Error("no manifest");
  for (const id of dropAnswers) delete manifest.modules[id]?.answers;
  await writeManifest(dir, manifest);
  rmSync(join(dir, BASE_DIR, ENV), { force: true });
  const env = readFileSync(join(dir, ENV), "utf8");
  writeFileSync(join(dir, ENV), env.replace(":3901", ":4000"));
}

function upgrade(apply: boolean) {
  return upgradeCommand({
    moduleIds: [],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers: [],
    assumeDefaults: false,
    cwd: dir,
    modules: [shared, plain],
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("modules recorded without answers", () => {
  test("one that takes no answers still lets the recorded render stand in for a missing base", async () => {
    await scaffoldOlder(["plain"]);
    expect(await upgrade(false)).toBe(0);
    expect(printed()).not.toContain("no base");
    expect(printed()).not.toContain("conflict");

    expect(await upgrade(true)).toBe(0);
    expect(readFileSync(join(dir, ENV), "utf8")).toContain(":4000");
    const manifest = await readManifest(dir);
    expect(manifest?.modules.plain?.answers).toEqual({});
  });

  test("a CLI older than the manifest's warns and still plans", async () => {
    await scaffoldOlder([]);
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    await writeManifest(dir, { ...manifest, cliVersion: "99.0.0" });
    expect(await upgrade(false)).toBe(1);
    expect(printed()).toContain("last upgraded by anbase 99.0.0");
  });

  test("the same CLI does not warn", async () => {
    await scaffoldOlder([]);
    expect(await upgrade(false)).toBe(0);
    expect(printed()).not.toContain("last upgraded by anbase");
  });

  test("one that takes answers still needs them, so the local edit is a conflict", async () => {
    await scaffoldOlder(["plain", "shared"]);
    expect(await upgrade(false)).toBe(1);
    expect(printed()).toContain("no base");
    expect(printed()).toContain("conflict");
  });
});
