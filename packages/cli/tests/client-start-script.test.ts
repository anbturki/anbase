import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  type CtxOptions,
  createCtx,
  MANIFEST_VERSION,
  writeManifest,
} from "@anbase/scaffold";
import { recordedBeforeFills } from "../src/answers";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";

const LOCAL_START = "bun --env-file=../../.env next start -p 3000";
const LOCAL_DEV = "bun --env-file=../../.env next dev -p 3000";
const PORTED_WEB_PORT = 3900;

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-client-start-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    target: "render",
  });
  await baseModule.apply(ctx, {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function writeClientScripts(scripts: Record<string, string>) {
  await ctx.write(
    "apps/client/package.json",
    `${JSON.stringify({ name: "client", scripts }, null, 2)}\n`,
    { overwrite: true },
  );
}

async function startScript(): Promise<string | undefined> {
  const pkg = JSON.parse(await ctx.read("apps/client/package.json"));
  return pkg.scripts.start;
}

async function devScript(): Promise<string | undefined> {
  const pkg = JSON.parse(await ctx.read("apps/client/package.json"));
  return pkg.scripts.dev;
}

/** The manifest this project's files were actually last rendered with: the
 * default web port, matching `LOCAL_START`/`LOCAL_DEV`. Written to disk so
 * `recordedAnswersOnDisk` (read by the client module during `apply`) finds
 * it, the way a real project's `.anbase/manifest.json` would before an
 * upgrade changes it. */
function writeOldManifestOnDisk(answers: Record<string, unknown> = {}) {
  return writeManifest(dir, {
    version: MANIFEST_VERSION,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    createdAt: "2026-09-30T00:00:00.000Z",
    files: {},
    modules: {
      base: {
        version: "0.1.0",
        appliedAt: "2026-09-30T00:00:00.000Z",
        answers,
      },
    },
  });
}

/** A ctx recording `base.portBlock=3900`, so the client module sees a changed web port. */
function portedCtx(extra: Partial<CtxOptions> = {}): Promise<Ctx> {
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    target: "render",
    manifest: {
      version: MANIFEST_VERSION,
      scope: "@demo",
      appName: "demo",
      preset: "web",
      createdAt: "2026-09-30T00:00:00.000Z",
      files: {},
      modules: {
        base: {
          version: "0.1.0",
          appliedAt: "2026-09-30T00:00:00.000Z",
          answers: { portBlock: PORTED_WEB_PORT },
        },
      },
    },
    ...extra,
  });
}

describe("client start script", () => {
  test("local by default: root .env and the web port, like dev", async () => {
    await writeClientScripts({ start: "next start" });
    await clientModule.apply(ctx, {});
    expect(await startScript()).toBe(LOCAL_START);
  });

  test("follows the web port answer", async () => {
    await writeOldManifestOnDisk();
    const ported = await portedCtx();
    await writeClientScripts({ start: "next start" });
    await clientModule.apply(ported, {});
    expect(await startScript()).toBe(
      "bun --env-file=../../.env next start -p 3900",
    );
  });

  test("stock keeps create-next-app's next start", async () => {
    await writeClientScripts({ start: "next start" });
    await clientModule.apply(ctx, { startScript: "stock" });
    expect(await startScript()).toBe("next start");
  });

  test("stock moves a generated local start back", async () => {
    await writeClientScripts({ start: LOCAL_START });
    await clientModule.apply(ctx, { startScript: "stock" });
    expect(await startScript()).toBe("next start");
  });

  test("stock writes no start into a project on disk that has none", async () => {
    const disk = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "web",
      exec: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
    });
    await writeClientScripts({ dev: "next dev" });
    await clientModule.apply(disk, { startScript: "stock" });
    expect(await startScript()).toBeUndefined();
  });

  test("stock renders create-next-app's next start, which the project has", async () => {
    await writeClientScripts({});
    await clientModule.apply(ctx, { startScript: "stock" });
    expect(await startScript()).toBe("next start");
  });

  test("a customised start is the project's own", async () => {
    await writeClientScripts({ start: "next start -H 0.0.0.0" });
    await clientModule.apply(ctx, {});
    expect(await startScript()).toBe("next start -H 0.0.0.0");
    await clientModule.apply(ctx, { startScript: "stock" });
    expect(await startScript()).toBe("next start -H 0.0.0.0");
  });

  test("switching to stock in the same upgrade as a port change still replaces a local start at the old port", async () => {
    await writeOldManifestOnDisk();
    const ported = await portedCtx();
    await writeClientScripts({ start: LOCAL_START });
    await clientModule.apply(ported, { startScript: "stock" });
    expect(await startScript()).toBe("next start");
  });

  test("a port change alone still follows an already-local start", async () => {
    await writeOldManifestOnDisk();
    await writeClientScripts({ start: LOCAL_START });
    const ported = await portedCtx();
    await clientModule.apply(ported, {});
    expect(await startScript()).toBe(
      "bun --env-file=../../.env next start -p 3900",
    );
  });

  test("a port change alone still follows an already-rendered dev script", async () => {
    await writeOldManifestOnDisk();
    await writeClientScripts({ dev: LOCAL_DEV });
    const ported = await portedCtx();
    await clientModule.apply(ported, {});
    expect(await devScript()).toBe(
      "bun --env-file=../../.env next dev -p 3900",
    );
  });

  test("on disk (not rendering), switching to stock in the same upgrade as a port change still replaces a local start at the old port", async () => {
    await writeOldManifestOnDisk();
    const disk = await portedCtx({
      target: undefined,
      exec: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
    });
    await writeClientScripts({ start: LOCAL_START });
    await clientModule.apply(disk, { startScript: "stock" });
    expect(await startScript()).toBe("next start");
  });

  test("a customised dev script survives a port change", async () => {
    await writeOldManifestOnDisk();
    const customised = `${LOCAL_DEV} --turbopack`;
    await writeClientScripts({ dev: customised });
    const ported = await portedCtx();
    await clientModule.apply(ported, {});
    expect(await devScript()).toBe(customised);
  });

  test("a hand-picked port survives a port change, even in the rendered shape", async () => {
    await writeOldManifestOnDisk();
    const handPicked = "bun --env-file=../../.env next dev -p 8080";
    await writeClientScripts({ dev: handPicked });
    const ported = await portedCtx();
    await clientModule.apply(ported, {});
    expect(await devScript()).toBe(handPicked);
  });

  test("a hand-picked start at the rendered shape survives a port change", async () => {
    await writeOldManifestOnDisk();
    const handPicked = "bun --env-file=../../.env next start -p 8080";
    await writeClientScripts({ start: handPicked });
    const ported = await portedCtx();
    await clientModule.apply(ported, {});
    expect(await startScript()).toBe(handPicked);
  });

  test("a project recorded before client 0.4.0 keeps stock", () => {
    const fills = recordedBeforeFills([clientModule], {
      version: MANIFEST_VERSION,
      scope: "@demo",
      appName: "demo",
      preset: "web",
      createdAt: "2026-09-30T00:00:00.000Z",
      files: {},
      modules: {
        client: {
          version: "0.3.3",
          appliedAt: "2026-09-30T00:00:00.000Z",
          answers: {},
        },
      },
    });
    expect(fills).toEqual([
      {
        moduleId: "client",
        key: "startScript",
        value: "stock",
        since: "0.4.0",
      },
    ]);
  });
});
