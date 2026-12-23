import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  type Ctx,
  type CtxTarget,
  createCtx,
  createLogger,
  type ExecOptions,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import { removeIfUnused } from "../src/modules/unused-package";
import { openNextClientCtx } from "./support/opennext-client";

const PKG = "@anbase/reverse-proxy";
const CLIENT = "apps/client";
const OK = { stdout: "", stderr: "", exitCode: 0 };

let dirs: string[];
let commands: string[][];

beforeEach(() => {
  dirs = [];
  commands = [];
});

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

async function recordExec(
  cmd: string,
  args: readonly string[],
  _opts?: ExecOptions,
) {
  commands.push([cmd, ...args]);
  return OK;
}

function removals(): string[][] {
  return commands.filter(([, verb]) => verb === "remove");
}

async function project(
  target: CtxTarget = "disk",
  preset = "web",
): Promise<Ctx> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-cli-unused-"));
  dirs.push(dir);
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset,
    target,
    exec: recordExec,
    log: createLogger({ quiet: true }),
  });
}

async function declare(ctx: Ctx, workspace: string, pkg: string) {
  await ctx.write(
    `${workspace}/package.json`,
    JSON.stringify({ name: "x", dependencies: { [pkg]: "^0.1.0" } }),
    { overwrite: true },
  );
}

describe("removeIfUnused", () => {
  test("uninstalls a package no source file names", async () => {
    const ctx = await project();
    await declare(ctx, CLIENT, PKG);
    await ctx.write(`${CLIENT}/src/app.ts`, "export const a = 1;\n");

    await removeIfUnused(ctx, CLIENT, PKG);

    expect(removals()).toEqual([["bun", "remove", PKG]]);
  });

  test("keeps it while any source file imports it, a subpath included", async () => {
    const ctx = await project();
    await declare(ctx, CLIENT, PKG);
    await ctx.write(
      `${CLIENT}/src/lib/proxy.ts`,
      `import { x } from '${PKG}/fetch';\nexport { x };\n`,
    );

    await removeIfUnused(ctx, CLIENT, PKG);

    expect(removals()).toEqual([]);
  });

  test("ignores installed packages, builds and dot directories", async () => {
    const ctx = await project();
    await declare(ctx, CLIENT, PKG);
    const mention = `import "${PKG}";\n`;
    await ctx.write(`${CLIENT}/node_modules/other/index.js`, mention);
    await ctx.write(`${CLIENT}/dist/index.js`, mention);
    await ctx.write(`${CLIENT}/.open-next/worker.js`, mention);

    await removeIfUnused(ctx, CLIENT, PKG);

    expect(removals()).toEqual([["bun", "remove", PKG]]);
  });

  test("an unreadable source file counts as importing it", async () => {
    const ctx = await project();
    await declare(ctx, CLIENT, PKG);
    await ctx.write(`${CLIENT}/src/locked.ts`, "export {};\n");
    chmodSync(ctx.resolve(`${CLIENT}/src/locked.ts`), 0o000);

    await removeIfUnused(ctx, CLIENT, PKG);

    chmodSync(ctx.resolve(`${CLIENT}/src/locked.ts`), 0o644);
    expect(removals()).toEqual([]);
  });

  test("a render uninstalls nothing", async () => {
    const ctx = await project("render");
    await declare(ctx, CLIENT, PKG);

    await removeIfUnused(ctx, CLIENT, PKG);

    expect(removals()).toEqual([]);
  });
});

describe("cloudflare-workers and @anbase/reverse-proxy", () => {
  const API_ANSWERS = { services: "API=demo-backend", apiBinding: "API" };

  async function client(): Promise<Ctx> {
    const { dir, ctx } = await openNextClientCtx("anbase-cli-unused-cf-", {
      target: "disk",
      exec: recordExec,
    });
    dirs.push(dir);
    return ctx;
  }

  async function applyRecorded(ctx: Ctx, answers: Answers) {
    await cloudflareWorkersModule.apply(ctx, answers);
    ctx.manifest.modules[cloudflareWorkersModule.id] = {
      version: cloudflareWorkersModule.version,
      appliedAt: "2026-10-05T00:00:00.000Z",
      answers,
    };
  }

  async function withReverseProxyInstalled(ctx: Ctx) {
    const pkg = JSON.parse(await ctx.read(`${CLIENT}/package.json`));
    pkg.dependencies[PKG] = "^0.1.0";
    await ctx.write(`${CLIENT}/package.json`, JSON.stringify(pkg), {
      overwrite: true,
    });
  }

  test("dropping apiBinding deletes apiFetch and uninstalls the package", async () => {
    const ctx = await client();
    await applyRecorded(ctx, API_ANSWERS);
    await withReverseProxyInstalled(ctx);

    await applyRecorded(ctx, { services: API_ANSWERS.services });

    expect(await ctx.exists(`${CLIENT}/src/lib/api-fetch.ts`)).toBe(false);
    expect(removals()).toEqual([["bun", "remove", PKG]]);
  });

  test("a re-apply that never had apiBinding leaves a package the project installed", async () => {
    const ctx = await client();
    await withReverseProxyInstalled(ctx);

    await applyRecorded(ctx, {});
    await applyRecorded(ctx, {});

    expect(removals()).toEqual([]);
  });

  test("removing the module uninstalls it unless other code imports it", async () => {
    const ctx = await client();
    await applyRecorded(ctx, API_ANSWERS);
    await withReverseProxyInstalled(ctx);
    await ctx.write(
      `${CLIENT}/src/lib/sent-link-proxy.ts`,
      `import { createFetchReverseProxy } from "${PKG}";\nexport { createFetchReverseProxy };\n`,
    );

    await cloudflareWorkersModule.revert?.(ctx, API_ANSWERS);

    const removed = removals().flat();
    expect(removed).not.toContain(PKG);
  });
});

describe("backend-workers and @anbase/durable", () => {
  const DURABLE = "@anbase/durable";
  const API: readonly BuiltInModuleId[] = [
    "base",
    "biome",
    "anbase",
    "shared",
    "backend",
  ];
  const WORKFLOWS = { workflows: "JOBS=app-jobs#DurableJobs" };

  function resolveModule(id: string) {
    return listBuiltInModules().find((m) => m.id === id);
  }

  async function apply(ctx: Ctx, answers: Answers, again: boolean) {
    await run(ctx, modulesByIds([...API, "backend-workers"]), {
      answers: { "backend-workers": answers },
      skipApplied: again,
      forceIds: again ? new Set(["backend-workers"]) : undefined,
      resolveModule,
    });
  }

  async function withDurableInstalled(ctx: Ctx) {
    const path = "apps/backend/package.json";
    const pkg = JSON.parse(await ctx.read(path));
    pkg.dependencies = { ...pkg.dependencies, [DURABLE]: "^0.1.0" };
    await ctx.write(path, JSON.stringify(pkg), { overwrite: true });
  }

  test("dropping workflows uninstalls it once the seeded jobs file is gone", async () => {
    const ctx = await project("disk", "api");
    await apply(ctx, WORKFLOWS, false);
    await withDurableInstalled(ctx);
    await ctx.deleteFile("apps/backend/src/jobs.ts");

    await apply(ctx, { workflows: "" }, true);

    expect(removals()).toContainEqual(["bun", "remove", DURABLE]);
  });

  test("while the seeded jobs file still imports it, it stays", async () => {
    const ctx = await project("disk", "api");
    await apply(ctx, WORKFLOWS, false);
    await withDurableInstalled(ctx);

    await apply(ctx, { workflows: "" }, true);

    expect(removals().flat()).not.toContain(DURABLE);
  });
});
