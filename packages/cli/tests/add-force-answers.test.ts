import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  type Manifest,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { defaultAnswers } from "../src/answers";
import { addCommand, withRecordedAnswers } from "../src/commands/add";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { outcomeExit } from "../src/results/command-io";

const MODULES: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
  "backend-workers",
];
const OK = { stdout: "", stderr: "", exitCode: 0 };
const offline: UpgradeExec = async () => OK;
const RECORDED = {
  environments: "dev",
  observability: "true,dev:false",
  observabilitySampling: "0.5",
};

let dir: string;
let out: ReturnType<typeof spyOn<NodeJS.WriteStream, "write">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-add-force-"));
  out = spyOn(process.stdout, "write").mockImplementation(() => true);
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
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
  await run(ctx, modulesByIds(MODULES), {
    answers: { "backend-workers": RECORDED },
  });
}

function forceAdd(answers: string[]) {
  return addCommand({
    moduleId: "backend-workers",
    yes: true,
    force: true,
    cwd: dir,
    answers,
    modules: listBuiltInModules(),
    exec: offline,
  }).then(outcomeExit);
}

describe("add --force keeps the recorded answers", () => {
  test("an --answer changes only its own key", async () => {
    await init();
    expect(await forceAdd(["backend-workers.deployScripts=false"])).toBe(0);

    const manifest = await readManifest(dir);
    expect(manifest?.modules["backend-workers"]?.answers).toEqual({
      ...RECORDED,
      deployScripts: false,
    });
    const wrangler = JSON.parse(
      readFileSync(join(dir, "apps/backend/wrangler.jsonc"), "utf8"),
    );
    expect(wrangler.observability).toEqual({
      enabled: true,
      head_sampling_rate: 0.5,
    });
    expect(wrangler.env.dev.observability).toEqual({ enabled: false });
  });

  test("with no --answer, the recorded answers are used as they are", async () => {
    await init();
    expect(await forceAdd([])).toBe(0);
    const manifest = await readManifest(dir);
    expect(manifest?.modules["backend-workers"]?.answers).toEqual(RECORDED);
  });
});

describe("add --force edge cases", () => {
  test("dropping an environment another answer names fails with the one-run fix", async () => {
    await init();
    expect(await forceAdd(["backend-workers.environments=prd"])).toBe(1);
    const written = out.mock.calls.map((call) => String(call[0])).join("");
    expect(written).toContain(
      "backend-workers: observability names dev, which is not one of backend-workers.environments (prd). Change both in one run: anbase add backend-workers --force --answer backend-workers.environments=<...> --answer backend-workers.observability=<without dev>.",
    );
  });

  test("a manifest too old to record answers is merged over the declared defaults", () => {
    const module = listBuiltInModules().find((m) => m.id === "backend-workers");
    if (!module) throw new Error("no backend-workers module");
    const manifest: Manifest = {
      version: 1,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      createdAt: "2026-05-02T00:00:00.000Z",
      modules: {
        "backend-workers": {
          version: "0.1.0",
          appliedAt: "2026-05-02T00:00:00.000Z",
        },
      },
      files: {},
    };
    const merged = withRecordedAnswers([module], manifest, {
      "backend-workers": { deployScripts: false },
    });
    // Recorded at 0.1.0, so the answer added in 0.3.0 keeps what it rendered.
    expect(merged["backend-workers"]).toEqual({
      ...defaultAnswers(module),
      buildOutdirPerEnvironment: false,
      deployScripts: false,
    });
  });
});
