import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  createLogger,
  revert,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

const BACKEND = "apps/backend";
const WRANGLER = `${BACKEND}/wrangler.jsonc`;
const WORKFLOWS = `${BACKEND}/src/lib/workflows.ts`;
const DURABLE = `${BACKEND}/src/lib/durable.ts`;
const BINDINGS = `${BACKEND}/src/lib/bindings.ts`;
const WORKER = `${BACKEND}/src/worker.ts`;
const JOBS = `${BACKEND}/src/jobs.ts`;
const EXPORT_LINE = 'export * from "./lib/workflows";';

let dir: string;
let ctx: Ctx;
let warnings: string[];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-workflows-"));
  warnings = [];
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  ctx.log.warn = (message: string) => {
    warnings.push(message);
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function backendWorkers() {
  const module = listBuiltInModules().find((m) => m.id === "backend-workers");
  if (!module) throw new Error("no backend-workers module");
  return module;
}

async function scaffold(answers: Answers): Promise<void> {
  await run(ctx, modulesByIds([...API, "backend-workers"]), {
    answers: { "backend-workers": answers },
  });
}

async function reapply(answers: Answers): Promise<void> {
  await run(ctx, modulesByIds([...API, "backend-workers"]), {
    answers: { "backend-workers": answers },
    skipApplied: true,
    forceIds: new Set(["backend-workers"]),
  });
}

async function wrangler(): Promise<unknown> {
  return Bun.JSONC.parse(await ctx.read(WRANGLER));
}

async function scripts(): Promise<unknown> {
  const pkg: unknown = JSON.parse(await ctx.read(`${BACKEND}/package.json`));
  return pkg;
}

const JOBS_ANSWERS = {
  environments: "dev,prd",
  workflows: "JOBS=demo-jobs#DurableJobs,prd:JOBS=jobs-live",
  workflowSchedules: "JOBS=*/5 * * * *;prd:JOBS=0 9,17 * * 1-5;dev:JOBS=off",
};

describe("backend-workers workflows", () => {
  test("without workflows nothing Workflow-shaped is written", async () => {
    await scaffold({});
    expect(await wrangler()).not.toHaveProperty("workflows");
    expect(await ctx.exists(WORKFLOWS)).toBe(false);
    expect(await ctx.exists(DURABLE)).toBe(false);
    expect(await ctx.exists(JOBS)).toBe(false);
    expect(await ctx.read(WORKER)).not.toContain(EXPORT_LINE);
    expect(await ctx.read(BINDINGS)).not.toContain("runInBindings");
  });

  test("each Worker gets its workflows entry, renamed per environment, with its own schedules", async () => {
    await scaffold(JOBS_ANSWERS);
    const entry = { binding: "JOBS", class_name: "DurableJobs" };
    expect(await wrangler()).toMatchObject({
      workflows: [{ ...entry, name: "demo-jobs", schedules: ["*/5 * * * *"] }],
      env: {
        dev: { workflows: [{ ...entry, name: "demo-jobs-dev" }] },
        prd: {
          workflows: [
            { ...entry, name: "jobs-live", schedules: ["0 9,17 * * 1-5"] },
          ],
        },
      },
    });
    const config = await ctx.read(WRANGLER);
    expect(config).not.toContain('"schedules": []');
  });

  test("generates the Workflow class, the executor, the scope and the jobs file", async () => {
    await scaffold(JOBS_ANSWERS);
    const workflows = await ctx.read(WORKFLOWS);
    expect(workflows).toStartWith(
      '/// <reference path="../../.wrangler/types/worker-configuration.d.ts" />',
    );
    expect(workflows).toContain(
      "export class DurableJobs extends WorkflowEntrypoint<WorkerBindings> {",
    );
    expect(workflows).toContain("const jobs = workflowJobs.DurableJobs;");
    expect(workflows).toContain(
      "runDurableJob(jobs, event, step, { aroundStep: scope })",
    );
    const durable = await ctx.read(DURABLE);
    expect(durable).toContain('const WORKFLOW_BINDINGS = ["JOBS"] as const;');
    expect(durable).toContain("export const durable = durableOn.JOBS;");
    const bindings = await ctx.read(BINDINGS);
    expect(bindings).toContain("  JOBS: WorkflowBindingLike;\n");
    expect(bindings).toContain("export function runInBindings<T>(");
    expect(bindings).toContain("export const around: WorkerAround = scope;");
    expect(await ctx.read(JOBS)).toContain("  DurableJobs: [],\n");
    expect(await ctx.read(WORKER)).toContain(EXPORT_LINE);
    expect(await scripts()).toMatchObject({
      scripts: {
        "cf-typegen":
          "mkdir -p .wrangler/types && wrangler types .wrangler/types/worker-configuration.d.ts",
        typecheck: "bun run cf-typegen && tsc --noEmit",
      },
    });
    const installs = ctx.recorded.flatMap((command) => command.args);
    expect(installs.some((arg) => arg.startsWith("@anbase/durable@"))).toBe(
      true,
    );
  });

  test("durableOn has an executor per Workflow; durableWorkflow picks the one durable starts on", async () => {
    const workflows = "JOBS=demo-jobs#Jobs,MAIL=demo-mail#Mail";
    await scaffold({ workflows });
    const byDefault = await ctx.read(DURABLE);
    expect(byDefault).toContain(
      '  JOBS: onWorkflow("JOBS"),\n  MAIL: onWorkflow("MAIL"),\n',
    );
    expect(byDefault).toContain("export const durable = durableOn.JOBS;");

    await reapply({ workflows, durableWorkflow: "JOBS" });
    expect(await ctx.read(DURABLE)).toBe(byDefault);

    await reapply({ workflows, durableWorkflow: "MAIL" });
    expect(await ctx.read(DURABLE)).toContain(
      "export const durable = durableOn.MAIL;",
    );
  });

  test("a long binding list wraps one per line, as biome lays it out", async () => {
    const long = [
      "FIRST_BACKGROUND_WORKFLOW",
      "SECOND_BACKGROUND_WORKFLOW",
      "THIRD_BACKGROUND_WORKFLOW",
    ];
    const workflows = long
      .map((binding, index) => `${binding}=w${index}#C${index}`)
      .join(",");
    await scaffold({ workflows });
    expect(await ctx.read(DURABLE)).toContain(
      'const WORKFLOW_BINDINGS = [\n  "FIRST_BACKGROUND_WORKFLOW",\n',
    );
  });

  test("workerTypesPath moves the generated reference, the typegen script and adds its ignore", async () => {
    await scaffold({
      workflows: "JOBS=demo-jobs#Jobs",
      workerTypesPath: "types/worker.d.ts",
    });
    expect(await ctx.read(WORKFLOWS)).toStartWith(
      '/// <reference path="../../types/worker.d.ts" />',
    );
    expect(await scripts()).toMatchObject({
      scripts: {
        "cf-typegen": "mkdir -p types && wrangler types types/worker.d.ts",
      },
    });
    expect(await ctx.read(`${BACKEND}/.gitignore`)).toContain(
      "/types/worker.d.ts\n",
    );

    await reapply({ workflows: "JOBS=demo-jobs#Jobs" });
    expect(await scripts()).toMatchObject({
      scripts: {
        "cf-typegen":
          "mkdir -p .wrangler/types && wrangler types .wrangler/types/worker-configuration.d.ts",
      },
    });
  });

  test("each cron field takes Cloudflare's characters and names", async () => {
    await scaffold({
      workflows: "JOBS=demo-jobs#Jobs",
      workflowSchedules: "JOBS=0 9 L JAN-MAR MON-FRI;JOBS=*/15 0-6 1W * SUN#2",
    });
    expect(await wrangler()).toMatchObject({
      workflows: [
        { schedules: ["0 9 L JAN-MAR MON-FRI", "*/15 0-6 1W * SUN#2"] },
      ],
    });
  });

  test("a repeated cron is written once", async () => {
    await scaffold({
      workflows: "JOBS=demo-jobs#Jobs",
      workflowSchedules: "JOBS=0 * * * *;JOBS=0 * * * *;JOBS=0 9 * * MON",
    });
    expect(await wrangler()).toMatchObject({
      workflows: [{ schedules: ["0 * * * *", "0 9 * * MON"] }],
    });
  });

  test("workflowJobsFile names the seeded file the classes import", async () => {
    await scaffold({
      workflows: "JOBS=demo-jobs#Jobs",
      workflowJobsFile: "tasks",
    });
    expect(await ctx.exists(`${BACKEND}/src/tasks.ts`)).toBe(true);
    expect(await ctx.read(WORKFLOWS)).toContain(
      'import { workflowJobs } from "../tasks";',
    );
  });

  test("dropping workflows removes anbase's entries and unedited files, and keeps the project's", async () => {
    await scaffold({ workflows: "JOBS=demo-jobs#Jobs" });
    const config = (await ctx.read(WRANGLER)).replace(
      '"workflows": [',
      '"workflows": [{ "binding": "MINE", "name": "mine", "class_name": "Mine" },',
    );
    writeFileSync(join(dir, WRANGLER), config);

    await reapply({ workflows: "" });

    expect(await wrangler()).toMatchObject({
      workflows: [{ binding: "MINE", name: "mine", class_name: "Mine" }],
    });
    expect(await ctx.exists(WORKFLOWS)).toBe(false);
    expect(await ctx.exists(DURABLE)).toBe(false);
    expect(await ctx.exists(JOBS)).toBe(true);
    expect(await ctx.read(WORKER)).not.toContain(EXPORT_LINE);
    expect(await scripts()).toMatchObject({
      scripts: { "cf-typegen": "wrangler types", typecheck: "tsc --noEmit" },
    });
  });

  test("an edited worker entry is kept, with the export line to add named", async () => {
    await scaffold({});
    writeFileSync(
      join(dir, WORKER),
      "export default { fetch: () => new Response() };\n",
    );

    await reapply({ workflows: "JOBS=demo-jobs#Jobs" });

    expect(await ctx.read(WORKER)).not.toContain(EXPORT_LINE);
    expect(warnings.join("\n")).toContain(`add \`${EXPORT_LINE}\` by hand`);
  });

  test("revert deletes the unedited generated files", async () => {
    await scaffold({ workflows: "JOBS=demo-jobs#Jobs" });
    await revert(ctx, backendWorkers(), {});
    expect(await ctx.exists(WORKFLOWS)).toBe(false);
    expect(await ctx.exists(DURABLE)).toBe(false);
  });

  test.each([
    [{ workflows: "JOBS=demo-jobs" }, "JOBS=demo-jobs needs a class"],
    [
      { workflows: "JOBS=a#Jobs,MORE=b#Jobs" },
      "workflows lists class Jobs twice",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "OTHER=* * * * *" },
      "workflowSchedules names OTHER, which is not one of workflows' bindings (JOBS)",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "JOBS=off" },
      "takes off only for one environment",
    ],
    [
      {
        environments: "dev",
        workflows: "JOBS=a#Jobs",
        workflowSchedules: "dev:JOBS=off;dev:JOBS=* * * * *",
      },
      "gives JOBS in dev both off and a cron",
    ],
    [{ environments: "dev", workflows: "JOBS=a#Jobs,stg:JOBS=b" }, "stg"],
    [
      { environments: "dev", workflows: `JOBS=${"a".repeat(62)}#Jobs` },
      "longer than a Workflow name may be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowJobsFile: "worker" },
      "workflowJobsFile",
    ],
    [{ workflows: "JOBS=a#WorkflowStep" }, "class WorkflowStep is a name"],
    [{ workflows: "JOBS=a#Promise" }, "class Promise is a name"],
    [{ workflows: "JOBS=a#WorkerBindings" }, "class WorkerBindings is a name"],
    [
      { workflows: "JOBS=a#Jobs", durableWorkflow: "MAIL" },
      "durableWorkflow must be one of workflows' bindings (JOBS), not MAIL",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "JOBS=* * * * ?" },
      "workflowSchedules must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "JOBS=0 9 * * XYZ" },
      "workflowSchedules must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "JOBS=L * * * *" },
      "workflowSchedules must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowSchedules: "JOBS=0 9 * MON *" },
      "workflowSchedules must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workerTypesPath: "../types.d.ts" },
      "workerTypesPath must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workerTypesPath: "types/.d.ts" },
      "workerTypesPath must be",
    ],
    [
      { workflows: "JOBS=a#Jobs", workflowJobsFile: "wOrker" },
      "workflowJobsFile",
    ],
  ])("refuses %p before writing anything", async (answers, message) => {
    await expect(scaffold(answers)).rejects.toThrow(message);
    expect(await ctx.exists(WRANGLER)).toBe(false);
  });
});
