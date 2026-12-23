import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  createGitMerger,
  createLogger,
  planUpgrade,
  readManifest,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import type {
  ContainerPlan,
  ContainerSpec,
} from "../src/modules/backend-workers/container-kinds";
import {
  containerClassSeed,
  jobScriptSeed,
} from "../src/modules/backend-workers/container-seeds";
import { containerJobsSource } from "../src/modules/backend-workers/container-sources";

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
const CLASSES = `${BACKEND}/src/lib/durable-objects.ts`;
const JOBS_FILE = `${BACKEND}/src/lib/container-jobs.ts`;
const RENDERER_CLASS = `${BACKEND}/src/objects/renderer.ts`;
const DOCKERFILE = `${BACKEND}/containers/renderer/Dockerfile`;
const JOB_SCRIPT = `${BACKEND}/containers/renderer/job.ts`;
const OK = { stdout: "", stderr: "", exitCode: 0 };

const RENDER = {
  workflows: "JOBS=demo-jobs#DurableJobs",
  durableObjects: "RENDERER=Renderer,ROOMS=ChatRoom",
  containers: "RENDERER",
} as const;

const DEFAULT_ENTRY = {
  class_name: "Renderer",
  image: "./containers/renderer/Dockerfile",
  instance_type: "lite",
  max_instances: 20,
};

let dir: string;
let ctx: Ctx;
let added: string[];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-containers-"));
  added = [];
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  const bunAdd = ctx.bunAdd.bind(ctx);
  ctx.bunAdd = async (workspace, pkgs) => {
    added.push(...pkgs.map((pkg) => `${workspace}:${pkg}`));
    await bunAdd(workspace, pkgs);
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function scaffold(answers: Answers): Promise<void> {
  await run(ctx, modulesByIds([...API, "backend-workers"]), {
    answers: { "backend-workers": answers },
  });
}

async function wrangler(): Promise<Record<string, unknown>> {
  return Bun.JSONC.parse(await ctx.read(WRANGLER)) as Record<string, unknown>;
}

function scaffoldFails(answers: Answers): Promise<void> {
  return scaffold(answers);
}

describe("backend-workers containers", () => {
  test("none by default: no containers entry, job helpers, image or package", async () => {
    await scaffold({ ...RENDER, containers: "" });
    expect((await wrangler()).containers).toBeUndefined();
    expect(await ctx.exists(JOBS_FILE)).toBe(false);
    expect(await ctx.exists(DOCKERFILE)).toBe(false);
    expect(await ctx.read(CLASSES)).not.toContain("ContainerProxy");
    expect(await ctx.read(RENDERER_CLASS)).toContain("extends DurableObject");
    expect(added.some((pkg) => pkg.includes("@cloudflare/containers"))).toBe(
      false,
    );
  });

  test("a container gets an entry in every Worker on its Durable Object binding and SQLite migration", async () => {
    await scaffold({ ...RENDER, environments: "dev,prd" });
    const config = await wrangler();
    expect(config.containers).toEqual([DEFAULT_ENTRY]);
    expect(await ctx.read(WRANGLER)).not.toContain("image_build_context");
    expect(config.env).toMatchObject({
      dev: { containers: [DEFAULT_ENTRY] },
      prd: { containers: [DEFAULT_ENTRY] },
    });
    expect(config.durable_objects).toEqual({
      bindings: [
        { name: "RENDERER", class_name: "Renderer" },
        { name: "ROOMS", class_name: "ChatRoom" },
      ],
    });
    expect(config.migrations).toEqual([
      { tag: "Renderer", new_sqlite_classes: ["Renderer"] },
      { tag: "ChatRoom", new_sqlite_classes: ["ChatRoom"] },
    ]);
    expect(added).toContain(`${BACKEND}:@cloudflare/containers@0.3.7`);
  });

  test("the class is seeded on @cloudflare/containers, ContainerProxy is exported, and the image is seeded", async () => {
    await scaffold(RENDER);
    const seed = await ctx.read(RENDERER_CLASS);
    expect(seed).toContain(
      'import { Container } from "@cloudflare/containers";',
    );
    expect(seed).toContain(
      "export class Renderer extends Container<WorkerBindings>",
    );
    expect(seed).toContain(
      'Renderer.outboundByHost = containerReportHandlers("RENDERER");',
    );
    expect(await ctx.read(`${BACKEND}/src/objects/chat-room.ts`)).toContain(
      "extends DurableObject",
    );
    expect(await ctx.read(CLASSES)).toContain(
      'export { ContainerProxy } from "@cloudflare/containers";',
    );
    expect(await ctx.read(DOCKERFILE)).toContain("FROM oven/bun:1.4.2-alpine");
    expect(await ctx.read(JOB_SCRIPT)).toContain("process.env.JOB_REPORT_URL");
    const jobs = await ctx.read(JOBS_FILE);
    expect(jobs).toContain("export function runRendererJob(");
    expect(jobs).toContain(
      'export const CONTAINER_WORKFLOWS = ["JOBS"] as const;',
    );
    expect(jobs).toContain(
      'export const CONTAINER_REPORT_HOST = "jobs.internal";',
    );
    expect(jobs).toContain('sleepAfter: "10m"');
    expect(jobs).toContain("enableInternet: false");
  });

  test("each answer changes what it names", async () => {
    await scaffold({
      ...RENDER,
      durableObjects: "RENDERER=Renderer,BUILDER=SiteBuilder",
      containers: "RENDERER,BUILDER",
      containerImages: "BUILDER=registry.cloudflare.com/acme/builder:1",
      containerInstanceTypes: "basic,BUILDER=standard-4",
      containerMaxInstances: "5,RENDERER=50",
      containerSleepAfter: "BUILDER=2h",
      containerInternet: "BUILDER=true",
      containerAllowedHosts: "RENDERER:media.example.com,cdn.example.com",
      containerBuildContexts: "RENDERER=.",
      containerReportHost: "report.local",
      containerDoneEvent: "job-finished",
      containerEnvPrefix: "WORK_",
      containersDir: "images",
    });
    expect((await wrangler()).containers).toEqual([
      {
        class_name: "Renderer",
        image: "./images/renderer/Dockerfile",
        image_build_context: ".",
        instance_type: "basic",
        max_instances: 50,
      },
      {
        class_name: "SiteBuilder",
        image: "registry.cloudflare.com/acme/builder:1",
        instance_type: "standard-4",
        max_instances: 5,
      },
    ]);
    expect(await ctx.exists(`${BACKEND}/images/renderer/Dockerfile`)).toBe(
      true,
    );
    expect(await ctx.exists(`${BACKEND}/images/site-builder/Dockerfile`)).toBe(
      false,
    );
    const jobs = await ctx.read(JOBS_FILE);
    expect(jobs).toContain(
      'allowedHosts: ["report.local", "media.example.com", "cdn.example.com"]',
    );
    expect(jobs).toContain('allowedHosts: ["report.local", "cdn.example.com"]');
    expect(jobs).toContain('sleepAfter: "2h",\n    enableInternet: true');
    expect(jobs).toContain(
      'export const CONTAINER_DONE_EVENT = "job-finished";',
    );
    expect(jobs).toContain('runId: "WORK_RUN_ID"');
    expect(jobs).toContain('"http://report.local/"');
    expect(await ctx.read(`${BACKEND}/images/renderer/job.ts`)).toContain(
      "process.env.WORK_REPORT_URL",
    );
  });

  const TWO = {
    ...RENDER,
    durableObjects: "RENDERER=Renderer,BUILDER=SiteBuilder",
    containers: "RENDERER,BUILDER",
  } as const;

  test("a bare build context and a bare allowed host apply to every container", async () => {
    await scaffold({
      ...TWO,
      containerBuildContexts: "..",
      containerAllowedHosts: "cdn.example.com",
    });
    const entries = (await wrangler()).containers as Record<string, unknown>[];
    expect(entries.map((entry) => entry.image_build_context)).toEqual([
      "..",
      "..",
    ]);
    const jobs = await ctx.read(JOBS_FILE);
    const lists = jobs.match(
      /allowedHosts: \["jobs.internal", "cdn.example.com"\]/g,
    );
    expect(lists).toHaveLength(2);
  });

  test("clearing a build context removes the one anbase wrote, and keeps the project's keys", async () => {
    await scaffold({ ...RENDER, containerBuildContexts: "." });
    const path = join(dir, WRANGLER);
    const config = Bun.JSONC.parse(readFileSync(path, "utf8")) as {
      containers: Record<string, unknown>[];
    };
    const [entry] = config.containers;
    if (!entry) throw new Error("no containers entry");
    entry.image_vars = { RELEASE: "1" };
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    await scaffold({ ...RENDER, containerBuildContexts: "" });
    expect((await wrangler()).containers).toEqual([
      { ...DEFAULT_ENTRY, image_vars: { RELEASE: "1" } },
    ]);
    expect(await ctx.read(WRANGLER)).not.toContain("image_build_context");
  });

  test("the report goes to the default Workflow first", async () => {
    await scaffold({
      ...RENDER,
      workflows: "JOBS=demo-jobs#DurableJobs,MAIL=demo-mail#Mail",
      durableWorkflow: "MAIL",
    });
    expect(await ctx.read(JOBS_FILE)).toContain(
      'export const CONTAINER_WORKFLOWS = ["MAIL", "JOBS"] as const;',
    );
  });

  test("a container needs a SQLite Durable Object with no route, and a Workflow to report to", async () => {
    const refusals: [Answers, string][] = [
      [
        { ...RENDER, containers: "OTHER" },
        "not one of durableObjects' bindings",
      ],
      [
        { ...RENDER, durableObjectStorage: "RENDERER=kv" },
        "needs SQLite storage",
      ],
      [
        {
          ...RENDER,
          durableObjectRoutes: "RENDERER=/render",
          durableObjectRouteAuth: "none",
        },
        "cannot have a durableObjectRoutes route",
      ],
      [{ ...RENDER, workflows: "" }, "workflows declares none"],
      [{ ...RENDER, containerInstanceTypes: "huge" }, "containerInstanceTypes"],
      [{ ...RENDER, containerSleepAfter: "10 minutes" }, "containerSleepAfter"],
      [{ ...RENDER, containerMaxInstances: "0" }, "containerMaxInstances"],
      [
        { ...RENDER, containerAllowedHosts: "ROOMS:a.example" },
        "not one of containers' bindings",
      ],
      [{ ...RENDER, containerReportHost: "http://x" }, "containerReportHost"],
      [{ ...RENDER, containerDoneEvent: "done.event" }, "containerDoneEvent"],
      [{ ...RENDER, containerEnvPrefix: "job_" }, "containerEnvPrefix"],
      [
        { ...RENDER, containerImages: "OTHER=./x" },
        "not one of containers' bindings",
      ],
    ];
    for (const [answers, message] of refusals) {
      expect(scaffoldFails(answers)).rejects.toThrow(message);
    }
  });

  test("keys the project adds to anbase's entry stay on every apply", async () => {
    await scaffold(RENDER);
    const path = join(dir, WRANGLER);
    const config = Bun.JSONC.parse(readFileSync(path, "utf8")) as {
      containers: Record<string, unknown>[];
    };
    const [entry] = config.containers;
    if (!entry) throw new Error("no containers entry");
    entry.image_vars = { RELEASE: "1" };
    entry.rollout_step_percentage = 50;
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    await scaffold({ ...RENDER, containerMaxInstances: "3" });
    expect((await wrangler()).containers).toEqual([
      {
        ...DEFAULT_ENTRY,
        max_instances: 3,
        image_vars: { RELEASE: "1" },
        rollout_step_percentage: 50,
      },
    ]);
  });

  test("dropping a container removes its entry and keeps the project's own", async () => {
    await scaffold(RENDER);
    const path = join(dir, WRANGLER);
    const config = Bun.JSONC.parse(readFileSync(path, "utf8")) as Record<
      string,
      unknown
    >;
    const own = { class_name: "Legacy", image: "./legacy/Dockerfile" };
    config.containers = [...(config.containers as unknown[]), own];
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    const warnings: string[] = [];
    const warn = ctx.log.warn.bind(ctx.log);
    ctx.log.warn = (message: string) => {
      warnings.push(message);
      warn(message);
    };
    await scaffold({ ...RENDER, containers: "" });
    expect(
      warnings.some((line) =>
        line.includes("Renderer is no longer a container"),
      ),
    ).toBe(true);
    expect((await wrangler()).containers).toEqual([own]);
    expect(await ctx.exists(JOBS_FILE)).toBe(false);
    expect(await ctx.read(CLASSES)).not.toContain("ContainerProxy");
  });
});

function containerSpec(overrides: Partial<ContainerSpec> = {}): ContainerSpec {
  return {
    binding: "RENDERER",
    className: "Renderer",
    image: "./containers/renderer/Dockerfile",
    seeded: true,
    buildContext: undefined,
    instanceType: "lite",
    maxInstances: 20,
    sleepAfter: "10m",
    internet: false,
    allowedHosts: [],
    ...overrides,
  };
}

function containerPlan(containers: ContainerSpec[]): ContainerPlan {
  return {
    containers,
    dir: "containers",
    reportHost: "jobs.internal",
    doneEvent: "container-done",
    envPrefix: "JOB_",
    workflows: ["JOBS", "MAIL"],
  };
}

describe("generated container files", () => {
  test("biome leaves every generated and seeded variant as written", async () => {
    await scaffold({});
    const two = containerPlan([
      containerSpec({ allowedHosts: ["a.example.com"] }),
      containerSpec({
        binding: "BUILDER_WITH_A_LONGER_NAME",
        className: "SiteBuilderWithALongerName",
        internet: true,
      }),
    ]);
    const variants: Record<string, string> = {
      "jobs-one.ts": containerJobsSource(containerPlan([containerSpec()])),
      "jobs-two.ts": containerJobsSource(two),
      "jobs-wide.ts": containerJobsSource({
        ...containerPlan([
          containerSpec({
            allowedHosts: [
              "media-one.example.com",
              "media-two.example.com",
              "*.r2.dev",
            ],
          }),
        ]),
        workflows: [
          "JOBS_WITH_A_LONG_NAME",
          "MAIL_WITH_A_LONG_NAME",
          "REPORTS_WITH_A_LONG_NAME",
        ],
      }),
      "seed-class.ts": containerClassSeed(containerSpec(), "objects"),
      "seed-long.ts": containerClassSeed(
        two.containers[1] ?? containerSpec(),
        "objects",
      ),
      "job.ts": jobScriptSeed(two),
    };
    const paths = Object.keys(variants).map(
      (name) => `${BACKEND}/src/lib/${name}`,
    );
    for (const [name, content] of Object.entries(variants)) {
      writeFileSync(join(dir, BACKEND, "src/lib", name), content);
    }
    const biome = Bun.spawnSync(
      [
        require.resolve("@biomejs/biome/bin/biome"),
        "check",
        "--write",
        ...paths,
      ],
      { cwd: dir },
    );
    expect(biome.stderr.toString()).not.toContain("error");
    for (const [name, content] of Object.entries(variants)) {
      expect(readFileSync(join(dir, BACKEND, "src/lib", name), "utf8")).toBe(
        content,
      );
    }
  });
});

describe("anbase upgrade renders containers", () => {
  test("adopting them plans the job helpers and refuses a missing Workflow", async () => {
    const disk = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    disk.exec = async (cmd, args, execOpts) => {
      if (cmd === "bun" && args[0] === "add") {
        const path = join(execOpts?.cwd ?? dir, "package.json");
        const pkg = existsSync(path)
          ? JSON.parse(readFileSync(path, "utf8"))
          : {};
        writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
      }
      return OK;
    };
    const { containers: _containers, ...withoutContainers } = RENDER;
    await run(disk, modulesByIds([...API, "backend-workers"]), {
      answers: { "backend-workers": withoutContainers },
    });
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      answers: { "backend-workers": { containers: "RENDERER" } },
    });
    const statuses = new Map(
      plan.files.map((file) => [file.path, file.status]),
    );
    expect(statuses.get(JOBS_FILE)).toBe("new");
    expect(statuses.get(WRANGLER)).toBe("fast-forward");
    const refused = planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      answers: { "backend-workers": { containers: "RENDERER", workflows: "" } },
    });
    expect(refused).rejects.toThrow("workflows declares none");
  });
});

describe("the generated job helper and report handler, run", () => {
  type Handler = (
    request: Request,
    env: unknown,
    ctx: { containerId: string },
  ) => Promise<Response>;
  interface Loaded {
    runRendererJob(
      ctx: unknown,
      options: Record<string, unknown>,
    ): Promise<unknown>;
    containerReportHandlers(binding: string): Record<string, Handler>;
  }

  // Each test has its own directory, so each loads a fresh copy.
  async function load(): Promise<Loaded & { calls: unknown[][] }> {
    const durable = join(import.meta.dir, "../../durable/src/index.ts");
    const source = containerJobsSource(containerPlan([containerSpec()]))
      .replace('"@anbase/durable"', JSON.stringify(durable))
      .replace('"./object-stubs"', '"./stubs"');
    mkdirSync(join(dir, "lib"), { recursive: true });
    writeFileSync(join(dir, "lib/container-jobs.ts"), source);
    writeFileSync(
      join(dir, "lib/stubs.ts"),
      `export const calls: unknown[][] = [];
export function renderer(name: string) {
  return {
    start: async (options: unknown) => { calls.push(["start", name, options]); },
    destroy: async () => { calls.push(["destroy", name]); },
  };
}\n`,
    );
    const stubs: { calls: unknown[][] } = await import(
      join(dir, "lib/stubs.ts")
    );
    const jobs: Loaded = await import(join(dir, "lib/container-jobs.ts"));
    return { ...jobs, calls: stubs.calls };
  }

  function fakeStep(report: object | null) {
    const steps: unknown[] = [];
    return {
      steps,
      step: {
        run: async (id: string, fn: () => unknown) => {
          steps.push(["run", id]);
          return fn();
        },
        sleep: async () => {},
        waitForEvent: async (id: string, options: unknown) => {
          steps.push(["wait", id, options]);
          return report;
        },
      },
    };
  }

  test("starts one container per job with the run's variables and waits for its event", async () => {
    const { runRendererJob, calls } = await load();
    const { step, steps } = fakeStep({ ok: true });
    const report = await runRendererJob(
      { runId: "run-1", step },
      { id: "render", timeoutMs: 60_000, envVars: { VIDEO: "v1" } },
    );
    expect(report).toEqual({ ok: true });
    expect(steps).toEqual([
      ["run", "render-start"],
      [
        "wait",
        "render-done",
        { event: "container-done-render", timeoutMs: 60_000 },
      ],
    ]);
    expect(calls).toEqual([
      [
        "start",
        "JOBS:run-1:render",
        {
          envVars: {
            VIDEO: "v1",
            JOB_RUN_ID: "run-1",
            JOB_ID: "render",
            JOB_WORKFLOW: "JOBS",
            JOB_REPORT_URL: "http://jobs.internal/",
          },
        },
      ],
    ]);
  });

  test("a timeout destroys the container unless told not to, and a bad id is refused", async () => {
    const { runRendererJob, calls } = await load();
    const { step } = fakeStep(null);
    const options = { id: "render", timeoutMs: 1_000, workflow: "MAIL" };
    expect(await runRendererJob({ runId: "r", step }, options)).toBeNull();
    expect(calls.at(-1)).toEqual(["destroy", "MAIL:r:render"]);
    await runRendererJob(
      { runId: "r2", step },
      { ...options, stopOnTimeout: false },
    );
    expect(calls.at(-1)?.[0]).toBe("start");
    expect(
      runRendererJob({ runId: "r", step }, { id: "a/b", timeoutMs: 1_000 }),
    ).rejects.toThrow("container job id must match");
  });

  // `status` set: sendEvent fails and the instance reports that status.
  function env(sent: unknown[], status?: string) {
    const workflow = {
      get: async (id: string) => ({
        sendEvent: async (event: unknown) => {
          if (status !== undefined) throw new Error("event not delivered");
          sent.push({ id, event });
        },
        status: async () => ({ status: status ?? "waiting" }),
      }),
    };
    return {
      JOBS: workflow,
      MAIL: workflow,
      RENDERER: {
        idFromName: (name: string) => ({ toString: () => `id(${name})` }),
      },
    };
  }

  function post(body: unknown): Request {
    return new Request("http://jobs.internal/", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  const BODY = {
    runId: "run-1",
    jobId: "render",
    workflow: "JOBS",
    ok: true,
    output: { key: "out.mp4" },
  };
  const OWN = { containerId: "id(JOBS:run-1:render)" };

  test("a report from the container a job started reaches its run", async () => {
    const handler = (await load()).containerReportHandlers("RENDERER")[
      "jobs.internal"
    ];
    if (!handler) throw new Error("no handler for the report host");
    const sent: unknown[] = [];
    const response = await handler(post(BODY), env(sent), OWN);
    expect(response.status).toBe(204);
    expect(sent).toEqual([
      {
        id: "run-1",
        event: {
          type: "container-done-render",
          payload: { ok: true, output: { key: "out.mp4" } },
        },
      },
    ]);
  });

  test("refuses another container's report, a bad body, a wrong method, a large body and an ended run", async () => {
    const handler = (await load()).containerReportHandlers("RENDERER")[
      "jobs.internal"
    ];
    if (!handler) throw new Error("no handler for the report host");
    const sent: unknown[] = [];
    const answers = [
      [await handler(post(BODY), env(sent), { containerId: "id(other)" }), 403],
      [await handler(post("not json"), env(sent), OWN), 400],
      [
        await handler(post({ ...BODY, workflow: "OTHER" }), env(sent), OWN),
        400,
      ],
      [await handler(post({ ...BODY, ok: "yes" }), env(sent), OWN), 400],
      [await handler(post({ ...BODY, jobId: "a/b" }), env(sent), OWN), 400],
      [
        await handler(new Request("http://jobs.internal/"), env(sent), OWN),
        405,
      ],
      [
        await handler(
          post({ ...BODY, output: "x".repeat(1_048_577) }),
          env(sent),
          OWN,
        ),
        413,
      ],
      [await handler(post(BODY), env(sent, "complete"), OWN), 409],
      [await handler(post(BODY), env(sent, "waiting"), OWN), 502],
    ] as const;
    expect(answers.map(([response]) => response.status)).toEqual(
      answers.map(([, status]) => status),
    );
    expect(sent).toEqual([]);
  });

  function streamed(chunks: number, chunkBytes: number, headers = {}): Request {
    let sentChunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sentChunks === chunks) return controller.close();
        sentChunks += 1;
        controller.enqueue(new Uint8Array(chunkBytes).fill(32));
      },
    });
    return new Request("http://jobs.internal/", {
      method: "POST",
      body,
      headers,
      duplex: "half",
    } as RequestInit);
  }

  test("reads no more than the limit, whatever Content-Length says", async () => {
    const handler = (await load()).containerReportHandlers("RENDERER")[
      "jobs.internal"
    ];
    if (!handler) throw new Error("no handler for the report host");
    const sent: unknown[] = [];
    const unbounded = await handler(streamed(40, 65_536), env(sent), OWN);
    expect(unbounded.status).toBe(413);
    for (const length of ["abc", "-1", "1.5"]) {
      const response = await handler(
        streamed(1, 2, { "content-length": length }),
        env(sent),
        OWN,
      );
      expect(response.status).toBe(400);
    }
    expect(sent).toEqual([]);
  });
});
