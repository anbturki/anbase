import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import {
  type Answers,
  createCtx,
  createGitMerger,
  createLogger,
  type ExecOptions,
  planUpgrade,
  readManifest,
  run,
} from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";
import {
  OPENNEXT_TEMPLATES,
  OPENNEXT_WRANGLER,
} from "./support/opennext-client";

const BACKEND = "apps/backend";
const CLIENT = "apps/client";
const DURABLE = "@anbase/durable";
const REVERSE_PROXY = "@anbase/reverse-proxy";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

type Deps = Record<string, string>;
interface Manifest {
  dependencies?: Deps;
  devDependencies?: Deps;
}

let dir: string;
let removals: string[][];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-upgrade-dropped-"));
  removals = [];
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const CLIENT_FILES: Record<string, string> = {
  [`${CLIENT}/package.json`]: `${JSON.stringify({
    name: "client",
    scripts: { dev: "next dev", build: "next build" },
    dependencies: { next: "16.3.6" },
  })}\n`,
  [`${CLIENT}/next.config.ts`]: "export default {};\n",
  [`${OPENNEXT_TEMPLATES}/wrangler.jsonc`]: OPENNEXT_WRANGLER,
  [`${OPENNEXT_TEMPLATES}/open-next.config.ts`]:
    'import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";\n{\n\tincrementalCache: r2IncrementalCache,\n}\n',
};

function writeClientFiles(): void {
  for (const [path, content] of Object.entries(CLIENT_FILES)) {
    const target = join(dir, path);
    if (existsSync(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

function readPkg(workspace: string): Manifest {
  return JSON.parse(readFileSync(join(dir, workspace, "package.json"), "utf8"));
}

function declared(workspace: string): string[] {
  const pkg = readPkg(workspace);
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
}

function nameOf(spec: string): string {
  const at = spec.lastIndexOf("@");
  return at > 0 ? spec.slice(0, at) : spec;
}

// Stands in for bun: `add` and `remove` edit the workspace's package.json,
// so a test reads what an install or an uninstall left there.
async function fakeBun(
  _cmd: string,
  args: readonly string[],
  opts?: ExecOptions,
) {
  if (args.some((arg) => arg.startsWith("create-next-app"))) {
    writeClientFiles();
    return OK;
  }
  const [verb, ...rest] = args;
  const cwd = opts?.cwd;
  const isBunVerb = verb === "add" || verb === "remove";
  if (!isBunVerb || cwd === undefined) return OK;
  const path = join(cwd, "package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  const specs = rest.filter((arg) => !arg.startsWith("-"));
  if (verb === "remove") {
    removals.push([relative(dir, cwd), ...specs]);
    for (const name of specs) {
      delete pkg.dependencies?.[name];
      delete pkg.devDependencies?.[name];
    }
  } else {
    pkg.dependencies ??= {};
    for (const spec of specs) pkg.dependencies[nameOf(spec)] = spec;
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
}

async function init(
  ids: readonly string[],
  answers: Record<string, Answers>,
  preset: string,
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset,
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeBun;
  writeClientFiles();
  await run(ctx, modulesByIds(ids), { answers });
}

const UPGRADE_DEFAULTS = {
  moduleIds: [],
  adopt: [],
  keep: [],
  take: [],
  assumeDefaults: false,
  modules: listBuiltInModules(),
  format: noFormat,
  formatWritten: noFormat,
};

function upgrade(answers: readonly string[], apply: boolean) {
  return upgradeCommand({
    ...UPGRADE_DEFAULTS,
    apply,
    answers,
    cwd: dir,
    exec: fakeBun,
  }).then(outcomeExit);
}

async function hookSteps(module: string, answers: Record<string, Answers>) {
  const manifest = await readManifest(dir);
  if (!manifest) throw new Error("no manifest");
  const plan = await planUpgrade({
    cwd: dir,
    manifest,
    modules: listBuiltInModules(),
    merger: createGitMerger(),
    format: noFormat,
    answers,
  });
  return plan.hooks.find((hook) => hook.module === module)?.steps;
}

describe("anbase upgrade drops @anbase/durable with the last Workflow", () => {
  const MODULES: readonly BuiltInModuleId[] = [
    ...PRESETS.api.modules,
    "backend-workers",
  ];
  const WORKFLOWS = { workflows: "JOBS=app-jobs#DurableJobs" };
  const JOBS_FILE = join(BACKEND, "src/jobs.ts");

  async function initWithWorkflows() {
    await init(MODULES, { "backend-workers": WORKFLOWS }, "api");
    expect(declared(BACKEND)).toContain(DURABLE);
  }

  test("the dry run lists the uninstall and changes nothing", async () => {
    await initWithWorkflows();

    const steps = await hookSteps("backend-workers", {
      "backend-workers": { workflows: "" },
    });
    const code = await upgrade(["backend-workers.workflows="], false);

    expect(steps).toEqual([
      `${BACKEND}: bun remove ${DURABLE}, once no source file there imports ${DURABLE}`,
    ]);
    expect(code).toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);
  });

  test("--apply removes it from apps/backend/package.json once nothing imports it", async () => {
    await initWithWorkflows();
    rmSync(join(dir, JOBS_FILE));

    const code = await upgrade(["backend-workers.workflows="], true);

    expect(code).toBe(0);
    for (const file of ["src/lib/workflows.ts", "src/lib/durable.ts"]) {
      expect(existsSync(join(dir, BACKEND, file))).toBe(false);
    }
    expect(declared(BACKEND)).not.toContain(DURABLE);
    expect(removals).toEqual([[BACKEND, DURABLE]]);
  });

  test("while the seeded jobs file still imports it, it stays", async () => {
    await initWithWorkflows();

    const code = await upgrade(["backend-workers.workflows="], true);

    expect(code).toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);
    expect(removals).toEqual([]);
  });

  test("a later --apply removes it once the jobs file that kept it is gone", async () => {
    await initWithWorkflows();
    expect(await upgrade(["backend-workers.workflows="], true)).toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);
    rmSync(join(dir, JOBS_FILE));

    const steps = await hookSteps("backend-workers", {});
    const code = await upgrade([], true);

    expect(steps).toEqual([
      `${BACKEND}: bun remove ${DURABLE}, once no source file there imports ${DURABLE}`,
    ]);
    expect(code).toBe(0);
    expect(declared(BACKEND)).not.toContain(DURABLE);
    expect(removals).toEqual([[BACKEND, DURABLE]]);
  });

  test("a failed uninstall is retried by the next --apply", async () => {
    await initWithWorkflows();
    rmSync(join(dir, JOBS_FILE));
    const failingRemove = async (
      cmd: string,
      args: readonly string[],
      opts?: ExecOptions,
    ) => {
      if (args[0] === "remove") throw new Error("bun remove failed");
      return fakeBun(cmd, args, opts);
    };

    const failed = await upgradeCommand({
      ...UPGRADE_DEFAULTS,
      answers: ["backend-workers.workflows="],
      apply: true,
      cwd: dir,
      exec: failingRemove,
    }).then(outcomeExit);
    expect(failed).not.toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);

    const code = await upgrade([], true);

    expect(code).toBe(0);
    expect(declared(BACKEND)).not.toContain(DURABLE);
  });

  test("an upgrade that keeps the Workflows plans and removes nothing", async () => {
    await initWithWorkflows();
    rmSync(join(dir, JOBS_FILE));

    const steps = await hookSteps("backend-workers", {});
    const code = await upgrade([], true);

    expect(steps).toEqual([]);
    expect(code).toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);
  });

  test("a project that imports it without Workflows keeps it, and the plan lists nothing", async () => {
    await init(MODULES, { "backend-workers": {} }, "api");
    await fakeBun("bun", ["add", `${DURABLE}@^0.1.0`], {
      cwd: join(dir, BACKEND),
    });
    writeFileSync(
      join(dir, BACKEND, "src/own-jobs.ts"),
      `export { inProcessExecutor } from "${DURABLE}";\n`,
    );

    const steps = await hookSteps("backend-workers", {});
    const code = await upgrade(["backend-workers.workflows="], true);

    expect(steps).toEqual([]);
    expect(code).toBe(0);
    expect(declared(BACKEND)).toContain(DURABLE);
    expect(removals).toEqual([]);
  });
});

describe("anbase upgrade drops @anbase/reverse-proxy with apiBinding", () => {
  const MODULES: readonly BuiltInModuleId[] = [
    "base",
    "biome",
    "anbase",
    "client",
    "cloudflare-workers",
  ];
  const API = { services: "API=demo-backend", apiBinding: "API" };

  async function initWithApiBinding() {
    await init(MODULES, { "cloudflare-workers": API }, "web");
    expect(declared(CLIENT)).toContain(REVERSE_PROXY);
  }

  test("the dry run lists the uninstall and changes nothing", async () => {
    await initWithApiBinding();

    const steps = await hookSteps("cloudflare-workers", {
      "cloudflare-workers": { apiBinding: "" },
    });
    const code = await upgrade(["cloudflare-workers.apiBinding="], false);

    expect(steps).toEqual([
      `${CLIENT}: bun remove ${REVERSE_PROXY}, once no source file there imports ${REVERSE_PROXY}`,
    ]);
    expect(code).toBe(0);
    expect(declared(CLIENT)).toContain(REVERSE_PROXY);
  });

  test("--apply removes it from apps/client/package.json once nothing imports it", async () => {
    await initWithApiBinding();

    const code = await upgrade(["cloudflare-workers.apiBinding="], true);

    expect(code).toBe(0);
    expect(existsSync(join(dir, CLIENT, "src/lib/api-fetch.ts"))).toBe(false);
    expect(declared(CLIENT)).not.toContain(REVERSE_PROXY);
    expect(removals).toEqual([[CLIENT, REVERSE_PROXY]]);
  });

  test("another file importing it keeps it installed", async () => {
    await initWithApiBinding();
    writeFileSync(
      join(dir, CLIENT, "src/lib/proxy.ts"),
      `export { createFetchReverseProxy } from "${REVERSE_PROXY}";\n`,
    );

    const code = await upgrade(["cloudflare-workers.apiBinding="], true);

    expect(code).toBe(0);
    expect(declared(CLIENT)).toContain(REVERSE_PROXY);
  });

  test("a later --apply removes it once that other file is gone", async () => {
    await initWithApiBinding();
    const proxy = join(dir, CLIENT, "src/lib/proxy.ts");
    writeFileSync(
      proxy,
      `export { createFetchReverseProxy } from "${REVERSE_PROXY}";\n`,
    );
    expect(await upgrade(["cloudflare-workers.apiBinding="], true)).toBe(0);
    rmSync(proxy);

    const code = await upgrade([], true);

    expect(code).toBe(0);
    expect(declared(CLIENT)).not.toContain(REVERSE_PROXY);
    expect(removals).toEqual([[CLIENT, REVERSE_PROXY]]);
  });
});
