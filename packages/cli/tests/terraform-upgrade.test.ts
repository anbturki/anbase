import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  "terraform",
];
const TF = "infra/terraform";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const offline: UpgradeExec = async () => OK;

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-terraform-upgrade-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function init(
  answers: Record<string, Answers> = {},
  extra: readonly BuiltInModuleId[] = [],
  base: readonly BuiltInModuleId[] = MODULES,
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => OK;
  const modules = modulesByIds([...base, ...extra]);
  await run(ctx, modules, { answers: withDefaultAnswers(modules, answers) });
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

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("anbase upgrade terraform --answer", () => {
  test("init records every default, so a later upgrade changes nothing", async () => {
    await init();
    const manifest = await readManifest(dir);
    expect(manifest?.modules.terraform?.answers).toMatchObject({
      environments: "dev,prd",
      stateBackend: "r2",
      edge: "cloudflare",
      database: "neon",
      keysDir: "~/.keys",
    });
    expect(await upgrade([], false)).toBe(0);
    expect(printed()).toContain(`unchanged     ${TF}/envs/dev/main.tf`);
    expect(printed()).toContain("22 unchanged");
    expect(printed()).not.toContain("fast-forward");
  });

  test("a new environment and a changed version reach the files, and the answer is recorded", async () => {
    await init();
    const answers = [
      "terraform.environments=dev,stg,prd",
      "terraform.postgresVersion=16,prd:17",
    ];

    expect(await upgrade(answers, false)).toBe(0);
    expect(printed()).toContain(`${TF}/envs/stg/main.tf`);
    expect(existsSync(join(dir, TF, "envs/stg/main.tf"))).toBe(false);

    expect(await upgrade(answers, true)).toBe(0);
    const errors = errorSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errors).toBe("");
    expect(file("envs/stg/main.tf")).toContain('name          = "demo-stg"');
    expect(file("envs/dev/main.tf")).toContain("pg_version    = 16");
    const manifest = await readManifest(dir);
    expect(manifest?.modules.terraform?.answers?.environments).toBe(
      "dev,stg,prd",
    );
    expect(manifest?.modules.terraform?.answers?.postgresVersion).toBe(
      "16,prd:17",
    );
    expect(file("envs/prd/main.tf")).toContain("pg_version    = 17");
  });

  test("a root the answers stop generating stays, since its state may hold resources", async () => {
    await init();
    const before = file("envs/prd/main.tf");
    expect(await upgrade(["terraform.environments=dev"], true)).toBe(0);
    expect(file("envs/prd/main.tf")).toBe(before);
    expect(printed()).not.toContain("no longer generated");
  });

  test("an invalid answer is refused before anything is written", async () => {
    await init();
    const before = file("envs/dev/versions.tf");
    await expect(
      upgrade(["terraform.stateBackend=gcs"], true),
    ).resolves.not.toBe(0);
    expect(file("envs/dev/versions.tf")).toBe(before);
  });

  test("an upgrade that would take resources out of a root refuses, unless their providers are kept", async () => {
    await init({ "backend-workers": { environments: "dev,prd" } }, [
      "backend-workers",
    ]);
    const dropPrd = "backend-workers.environments=dev";
    const before = file("envs/prd/providers.tf");

    expect(await upgrade([dropPrd], true, ["backend-workers"])).toBe(1);
    const errors = errorSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errors).toContain(
      "terraform: this upgrade takes prd:workers/demo-backend-prd, prd:hyperdrive out of their roots",
    );
    expect(errors).toContain(
      "--answer terraform.retained=prd:workers/demo-backend-prd,prd:hyperdrive",
    );
    expect(file("envs/prd/providers.tf")).toBe(before);

    const keep =
      "terraform.retained=prd:workers/demo-backend-prd,prd:hyperdrive";
    expect(await upgrade([dropPrd, keep], true, ["backend-workers"])).toBe(0);
    expect(file("envs/prd/main.tf")).not.toContain(
      'module "worker_demo_backend_prd"',
    );
    expect(file("envs/prd/providers.tf")).toContain('alias     = "workers"');
  });
});

describe("terraform added after the Workers it observes", () => {
  const TOKENS =
    "terraform.tokens=workers,hyperdrive,plan:dev,plan:prd,deploy:dev,deploy:prd";

  async function initWithWorkers(): Promise<void> {
    await init(
      { "backend-workers": { environments: "dev,prd" } },
      ["backend-workers"],
      MODULES.filter((id) => id !== "terraform"),
    );
  }

  function addTerraform(answers: string[]) {
    return addCommand({
      moduleId: "terraform",
      yes: true,
      force: false,
      cwd: dir,
      answers,
      modules: listBuiltInModules(),
      exec: offline,
    }).then(outcomeExit);
  }

  function errors(): string {
    return errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
  }

  for (const extra of [
    [],
    ["terraform.envsDir=roots"],
    ["terraform.terraformBinary=tofu"],
  ]) {
    test(`anbase add terraform --answer ${[TOKENS, ...extra].join(" --answer ")} applies`, async () => {
      await initWithWorkers();
      expect(await addTerraform([TOKENS, ...extra])).toBe(0);
      expect(errors()).toBe("");
      const manifest = await readManifest(dir);
      expect(manifest?.modules.terraform?.answers?.tokens).toBe(
        TOKENS.slice("terraform.tokens=".length),
      );
    });
  }

  test("anbase upgrade terraform --answer tokens --apply applies", async () => {
    await initWithWorkers();
    expect(await addTerraform([])).toBe(0);
    expect(
      await upgrade([TOKENS, "terraform.terraformBinary=tofu"], true),
    ).toBe(0);
    expect(errors()).toBe("");
    const manifest = await readManifest(dir);
    expect(manifest?.modules.terraform?.answers?.terraformBinary).toBe("tofu");
  });
});
