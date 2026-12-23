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
  type Answers,
  createCtx,
  createLogger,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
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
  "backend-workers",
  "terraform",
];
const TF = "infra/terraform";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const offline: UpgradeExec = async () => OK;
const KEPT = "prd:workers/demo-backend-prd,prd:hyperdrive";

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-terraform-guards-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function init(answers: Record<string, Answers> = {}): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => OK;
  const modules = modulesByIds(MODULES);
  await run(ctx, modules, {
    answers: withDefaultAnswers(modules, {
      "backend-workers": { environments: "dev,prd" },
      ...answers,
    }),
  });
}

function upgrade(answers: string[], apply: boolean, moduleIds = ["terraform"]) {
  return upgradeCommand({
    moduleIds,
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

function file(path: string): string {
  return readFileSync(join(dir, TF, path), "utf8");
}

function errors(): string {
  return errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

async function keepPrdParts(): Promise<void> {
  await init();
  const dropPrd = [
    "backend-workers.environments=dev",
    `terraform.retained=${KEPT}`,
  ];
  expect(await upgrade(dropPrd, true, ["backend-workers"])).toBe(0);
  expect(file("envs/prd/main.tf")).toContain("destroy = false");
}

describe("turning preventDestroy off for a root with kept parts", () => {
  test("anbase upgrade refuses unless release names every kept part, and writes nothing", async () => {
    await keepPrdParts();
    const before = file("envs/prd/main.tf");

    expect(
      await upgrade(["terraform.preventDestroy=true,prd:false"], true),
    ).toBe(1);
    expect(errors()).toContain(
      "terraform: turning preventDestroy off makes the next apply destroy module.worker_demo_backend_prd (prd:workers/demo-backend-prd), module.hyperdrive (prd:hyperdrive)",
    );
    expect(errors()).toContain(`--answer terraform.release=${KEPT}`);
    expect(file("envs/prd/main.tf")).toBe(before);
    const recorded = await readManifest(dir);
    expect(recorded?.modules.terraform?.answers?.preventDestroy).toBe("true");

    const named = [
      "terraform.preventDestroy=true,prd:false",
      `terraform.release=${KEPT}`,
    ];
    expect(await upgrade(named, true)).toBe(0);
    expect(file("envs/prd/main.tf")).toContain("destroy = true");
    expect(file("envs/prd/main.tf")).not.toContain("destroy = false");
  });

  test("anbase add --force refuses the same way before anything is written", async () => {
    await keepPrdParts();
    const before = file("envs/prd/main.tf");
    const add = (answers: string[]) =>
      addCommand({
        moduleId: "terraform",
        yes: true,
        force: true,
        cwd: dir,
        answers,
        modules: listBuiltInModules(),
        exec: offline,
      }).then(outcomeExit);

    expect(await add(["terraform.preventDestroy=false"])).toBe(1);
    expect(errors()).toContain(`--answer terraform.release=${KEPT}`);
    expect(file("envs/prd/main.tf")).toBe(before);

    expect(
      await add([
        "terraform.preventDestroy=false",
        `terraform.release=${KEPT}`,
      ]),
    ).toBe(0);
    expect(file("envs/prd/main.tf")).toContain("destroy = true");
  });

  test("a flip with nothing kept goes through, and the upgrade says to re-run init", async () => {
    await init();
    expect(
      await upgrade(["terraform.preventDestroy=true,dev:false"], false),
    ).toBe(0);
    expect(printed()).toContain(
      `terraform: preventDestroy changed for dev, so ${TF}/envs/dev now sources the other copy of its guarded modules; run bash ${TF}/bin/tf -chdir=${TF}/envs/dev init before its next plan.`,
    );
    expect(printed()).not.toContain("preventDestroy changed for prd");
  });
});

describe("moving a root's state into a bucket of its own", () => {
  test("the upgrade says how to carry the state over, and --apply points the root at its bucket", async () => {
    await init();
    const answer = ["terraform.stateScope=shared,prd:environment"];
    expect(await upgrade(answer, false)).toBe(0);
    expect(printed()).toContain(
      `terraform: prd now keeps its state in demo-tfstate-prd, with keys of its own. Before --apply, save the state: bash ${TF}/bin/tf -chdir=${TF}/envs/prd state pull > prd.tfstate.`,
    );
    expect(printed()).not.toContain("dev now keeps its state");
    expect(await upgrade(answer, true)).toBe(0);
    expect(file("envs/prd/versions.tf")).toContain('"demo-tfstate-prd"');
    expect(file("bootstrap/main.tf")).toContain('"tfstate_prd"');
  });
});
