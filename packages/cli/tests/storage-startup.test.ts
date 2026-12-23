import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  createLogger,
  readManifest,
  revert,
  run,
  writeManifest,
} from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { entryFile } from "../src/modules/backend/entry";
import {
  CHECK_SETS,
  checkSubsets,
} from "../src/modules/backend/entry-templates";
import { KNOWN_STARTUP_CHECKS } from "../src/modules/startup-checks";
import { STORAGE_CLIENT_0_2 } from "../src/modules/storage/legacy-sources";
import { STORAGE_CLIENT } from "../src/modules/storage/sources";
import { outcomeExit } from "../src/results/command-io";
import {
  MISSING_S3_SETTING,
  runGenerated,
  S3_SETTINGS,
} from "./support/generated-harness";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "storage",
];

const ENTRY = "apps/backend/src/index.ts";
const STORAGE = "apps/backend/src/lib/storage.ts";
const CHECK_CALL = "  assertStorageConfigured();\n  serve(config.server.port);";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

// Stands in for the routes barrel; the timer stops a server that started.
const ROUTES = `setTimeout(() => {
  console.log("started");
  process.exit(0);
}, 300);

export const routes = <T>(app: T): T => app;
`;

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-storage-startup-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => OK;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function read(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function write(path: string, content: string): void {
  writeFileSync(join(dir, path), content);
}

async function init(storage: Answers = {}): Promise<void> {
  await run(ctx, modulesByIds(API), { answers: { storage } });
}

async function startBackend(env: Readonly<Record<string, string>>) {
  return runGenerated(
    dir,
    {
      "index.ts": read(ENTRY),
      "lib/storage.ts": read(STORAGE),
      "routes.ts": ROUTES,
    },
    "./index.ts",
    env,
  );
}

function upgrade(answers: readonly string[]) {
  return upgradeCommand({
    moduleIds: [],
    apply: true,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

// What storage 0.2.0 and backend 0.5.0 wrote: an entry with no check, and a
// store built at import, recorded as their own generated base.
async function asStorage02(): Promise<void> {
  const legacyEntry = entryFile("@demo", ["/healthz"]);
  for (const [path, content] of [
    [ENTRY, legacyEntry],
    [STORAGE, STORAGE_CLIENT_0_2],
  ] as const) {
    write(path, content);
    write(`.anbase/base/${path}`, content);
  }
  const manifest = await readManifest(dir);
  const storage = manifest?.modules.storage;
  const backend = manifest?.modules.backend;
  if (!manifest || !storage || !backend) throw new Error("no manifest");
  await writeManifest(dir, {
    ...manifest,
    modules: {
      ...manifest.modules,
      storage: { ...storage, version: "0.2.0", answers: {} },
      backend: { ...backend, version: "0.5.0" },
    },
  });
}

describe("storage.checkAtStartup", () => {
  test("by default the Bun entry fails at startup without S3 settings", async () => {
    await init();
    expect(read(ENTRY)).toContain(
      'import { assertStorageConfigured } from "./lib/storage";',
    );
    expect(read(ENTRY)).toContain(CHECK_CALL);

    const missing = await startBackend({});
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain(MISSING_S3_SETTING);
    expect(missing.stdout).not.toContain("started");

    const configured = await startBackend(S3_SETTINGS);
    expect(configured.stdout).toBe("started\n");
  });

  test("false leaves the entry alone, so it starts without S3 settings", async () => {
    await init({ checkAtStartup: false });
    expect(read(ENTRY)).not.toContain("assertStorageConfigured");

    const started = await startBackend({});
    expect(started.stdout).toBe("started\n");
  });

  test("removing storage takes the check out of the entry", async () => {
    await init();
    const storage = modulesByIds(["storage"])[0];
    if (!storage) throw new Error("no storage module");
    await revert(ctx, storage, {});
    expect(read(ENTRY)).toBe(entryFile("@demo", ["/healthz"]));
  });

  test("an entry the project edited is left alone", async () => {
    await run(ctx, modulesByIds(API.filter((id) => id !== "storage")), {});
    const edited = `${read(ENTRY)}// mine\n`;
    write(ENTRY, edited);
    await run(ctx, modulesByIds(API), { skipApplied: true });
    expect(read(ENTRY)).toBe(edited);
  });

  test("an edited entry that already matches the checks gets no warning", async () => {
    await run(ctx, modulesByIds(API.filter((id) => id !== "storage")), {});
    write(ENTRY, `${read(ENTRY)}// mine\n`);
    const warn = spyOn(ctx.log, "warn");

    await run(ctx, modulesByIds(API), {
      skipApplied: true,
      answers: { storage: { checkAtStartup: false } },
    });

    expect(warn.mock.calls.flat().join("\n")).not.toContain(ENTRY);
  });

  test("removing storage from an edited entry that still calls the check names what to remove", async () => {
    await init();
    write(ENTRY, `${read(ENTRY)}// mine\n`);
    const warn = spyOn(ctx.log, "warn");
    const storage = modulesByIds(["storage"])[0];
    if (!storage) throw new Error("no storage module");

    await revert(ctx, storage, {});

    expect(warn.mock.calls.flat().join("\n")).toContain(
      'remove the import of assertStorageConfigured from "./lib/storage"',
    );
  });

  test("an entry is never given a check its module's file does not export", async () => {
    await init();
    write(STORAGE, STORAGE_CLIENT_0_2);
    write(ENTRY, entryFile("@demo", ["/healthz"]));

    await run(ctx, modulesByIds([...API, "backend-workers"]), {
      skipApplied: true,
    });

    expect(read(ENTRY)).toContain('import { build } from "./app";');
    expect(read(ENTRY)).not.toContain("assertStorageConfigured");
  });

  test("the entry matchers try every subset of the known checks", () => {
    expect(CHECK_SETS).toEqual(checkSubsets(KNOWN_STARTUP_CHECKS));
  });
});

describe("upgrading a project storage 0.2.0 generated", () => {
  test("fast-forwards storage.ts and the entry, which still fails at startup", async () => {
    await init();
    await asStorage02();

    expect(await upgrade([])).toBe(0);

    expect(read(STORAGE)).toBe(STORAGE_CLIENT);
    expect(read(ENTRY)).toContain(CHECK_CALL);
    const missing = await startBackend({});
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain(MISSING_S3_SETTING);
  });

  test("with checkAtStartup=false the upgraded entry starts without S3 settings", async () => {
    await init();
    await asStorage02();

    expect(await upgrade(["storage.checkAtStartup=false"])).toBe(0);

    expect(read(ENTRY)).not.toContain("assertStorageConfigured");
    const started = await startBackend({});
    expect(started.stdout).toBe("started\n");
  });

  test("backend-workers moves the check into the shared entry", async () => {
    await run(ctx, modulesByIds([...API, "backend-workers"]), {});
    const entry = read(ENTRY);
    expect(entry).toContain('import { build } from "./app";');
    expect(entry).toContain(CHECK_CALL);
  });
});
