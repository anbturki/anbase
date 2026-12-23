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
  createCtx,
  createLogger,
  MANIFEST_PATH,
  type Manifest,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { outcomeExit } from "../src/results/command-io";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];
const OLD = "0.0.1";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const offline: UpgradeExec = async () => OK;

let dir: string;
let out: ReturnType<typeof spyOn<NodeJS.WriteStream, "write">>;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-add-outdated-"));
  out = spyOn(process.stdout, "write").mockImplementation(() => true);
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  out.mockClear();
  logSpy.mockClear();
  errorSpy.mockClear();
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function init(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: offline,
  });
  await run(ctx, modulesByIds(API));
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

/** A manifest written by an older CLI, whose modules were at older versions. */
async function recordOld(ids: readonly string[]): Promise<void> {
  const m = await manifest();
  for (const id of ids) {
    const entry = m.modules[id];
    if (entry) entry.version = OLD;
  }
  writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m, null, 2));
}

function add(moduleId: string) {
  return addCommand({
    moduleId,
    yes: true,
    force: false,
    cwd: dir,
    answers: [],
    modules: listBuiltInModules(),
    exec: offline,
  }).then(outcomeExit);
}

function written(): string {
  const stdout = out.mock.calls.map((call) => String(call[0])).join("");
  const logged = logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
  return `${stdout}\n${logged}`;
}

describe("add is truthful about applied modules it does not re-render", () => {
  test("an outdated require is listed as behind, not as an upgrade, and keeps its version", async () => {
    await init();
    await recordOld(["shared"]);
    expect(await add("cache")).toBe(0);
    const text = written();
    expect(text).not.toContain("Upgrades");
    expect(text).toContain("Behind this CLI, left as they are (1)");
    expect(text).toContain("anbase upgrade --apply");
    expect((await manifest()).modules.shared?.version).toBe(OLD);
    expect((await manifest()).modules.cache).toBeDefined();
  });

  test("adding an applied, outdated module is a noop that points at upgrade", async () => {
    await init();
    await recordOld(["backend"]);
    const before = readFileSync(join(dir, MANIFEST_PATH), "utf8");
    expect(await add("backend")).toBe(0);
    expect(written()).toContain("anbase upgrade backend --apply");
    expect(readFileSync(join(dir, MANIFEST_PATH), "utf8")).toBe(before);
  });

  test("an answer for an outdated module is refused rather than ignored", async () => {
    await init();
    await recordOld(["backend"]);
    const code = await addCommand({
      moduleId: "cache",
      yes: true,
      force: false,
      cwd: dir,
      answers: ["backend.extensionFile=routes.ts"],
      modules: listBuiltInModules(),
      exec: offline,
    }).then(outcomeExit);
    expect(code).toBe(1);
    const errors = errorSpy.mock.calls.map((call) => call.join(" ")).join("");
    expect(errors).toContain('"backend" is not a module this command applies');
  });
});
