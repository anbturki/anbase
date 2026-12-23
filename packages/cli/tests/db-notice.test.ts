import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  createGitMerger,
  createLogger,
  planUpgrade,
  readManifest,
  revert,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  dbClient,
  dbClientBeforeNotice,
  workerDbClient,
  workerDbClientBeforeNotice,
} from "../src/modules/db/sources";

const REPO = join(import.meta.dir, "../../..");
const TSC = join(REPO, "node_modules/.bin/tsc");
const BIOME = require.resolve("@biomejs/biome/bin/biome");
const TSC_TIMEOUT_MS = 30_000;
const CLIENT = "packages/db/src/client.ts";
const SCOPE = "@demo";
const DB_ONLY: readonly BuiltInModuleId[] = ["base", "anbase", "shared", "db"];
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

// The Bun client as db 0.7 wrote it, before notices reached the logger.
const LEGACY_DB_CLIENT = `import { createLazySingleton, createPostgresDb } from "@anbase/db";
import { config } from "@demo/shared/config";
import * as schema from "./schemas";

// The singleton is a lazy proxy: importing this file never opens a
// connection, only the first property access does. The placeholder URL lets
// static tools (drizzle-kit, schema generators) import the module without
// DATABASE_URL; a real query against it fails with ECONNREFUSED instead.
const PLACEHOLDER_URL = "postgres://placeholder:placeholder@localhost:5432/placeholder";

export const database = createLazySingleton(() =>
  createPostgresDb({ url: config.database.url ?? PLACEHOLDER_URL, schema }),
);
`;

let dir: string;
let ctx: Ctx;

async function renderCtx(): Promise<Ctx> {
  return await createCtx({
    cwd: dir,
    scope: SCOPE,
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-db-notice-"));
  ctx = await renderCtx();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function revertModule(id: BuiltInModuleId): Promise<void> {
  const module = resolveModule(id);
  if (!module) throw new Error(`no ${id} module`);
  await revert(ctx, module, { resolveModule });
}

describe("db client notices", () => {
  test("the pre-notice client is kept byte for byte, so projects still on it switch runtimes", () => {
    expect(dbClientBeforeNotice(SCOPE)).toBe(LEGACY_DB_CLIENT);
  });

  test("by default log at debug through the project logger", async () => {
    await run(ctx, modulesByIds(DB_ONLY), {});
    const client = await ctx.read(CLIENT);
    expect(client).toBe(dbClient(SCOPE, "debug"));
    expect(client).toContain(
      'const logger = createLogger({ name: "db", level: config.log.level });\nconst onNotice = logPostgresNotice(logger, { level: "debug" });\n',
    );
    expect(client).not.toContain("console.");
    expect(ctx.recorded).toContainEqual({
      cmd: "bun",
      args: expect.arrayContaining([
        expect.stringMatching(/^@anbase\/db@/),
        expect.stringMatching(/^@anbase\/logger@/),
      ]),
      cwd: join(dir, "packages/db"),
    });
  });

  test("noticeLogLevel sets the level in the Bun and the Worker client", async () => {
    await run(ctx, modulesByIds(DB_ONLY), {
      answers: { db: { noticeLogLevel: "warn" } },
    });
    expect(await ctx.read(CLIENT)).toBe(dbClient(SCOPE, "warn"));

    await run(ctx, modulesByIds([...API, "backend-workers"]), {
      answers: { db: { noticeLogLevel: "warn" } },
      skipApplied: true,
    });
    const worker = await ctx.read(CLIENT);
    expect(worker).toBe(workerDbClient(SCOPE, "warn"));
    expect(worker).toContain(
      "  fallback: () => ({ url: databaseUrl(), schema }),\n  onNotice,\n});",
    );
  });

  test("an unknown noticeLogLevel is refused before anything is written", async () => {
    await expect(
      run(ctx, modulesByIds(DB_ONLY), {
        answers: { db: { noticeLogLevel: "loud" } },
      }),
    ).rejects.toThrow(
      "db: noticeLogLevel must be one of fatal, error, warn, info, debug, trace, silent, not loud.",
    );
    expect(await ctx.exists(CLIENT)).toBe(false);
  });

  test("backend-workers switches a pre-notice client to its own generation, and back", async () => {
    await run(ctx, modulesByIds(API), {});
    await ctx.write(CLIENT, dbClientBeforeNotice(SCOPE), { overwrite: true });

    await run(ctx, modulesByIds([...API, "backend-workers"]), {
      skipApplied: true,
    });
    expect(await ctx.read(CLIENT)).toBe(workerDbClientBeforeNotice(SCOPE));

    await revertModule("backend-workers");
    expect(await ctx.read(CLIENT)).toBe(dbClientBeforeNotice(SCOPE));
  });

  // Switching runtimes compares the client byte for byte after init's biome pass.
  test("biome leaves both clients as generated", async () => {
    for (const modules of [API, [...API, "backend-workers"] as const]) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir);
      ctx = await renderCtx();
      await run(ctx, modulesByIds(modules), {});
      const before = await ctx.read(CLIENT);
      const biome = Bun.spawnSync([BIOME, "check", "--write", CLIENT], {
        cwd: dir,
      });
      expect(biome.stderr.toString()).not.toContain("error");
      expect(await ctx.read(CLIENT)).toBe(before);
    }
  });
});

describe("the generated client against the real packages", () => {
  function packageDir(name: string, from: string): string {
    return dirname(Bun.resolveSync(`${name}/package.json`, from));
  }

  function link(name: string, target: string): void {
    const path = join(dir, "node_modules", name);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  }

  // Linked from this repo's install so the check runs offline.
  function linkDependencies(): void {
    const db = join(REPO, "packages/db");
    const typesBun = realpathSync(join(REPO, "node_modules/@types/bun"));
    const bunTypes = packageDir("bun-types", typesBun);
    link("@anbase/db", db);
    link("@anbase/logger", join(REPO, "packages/logger"));
    link("@anbase/env", join(REPO, "packages/env"));
    link("zod", packageDir("zod", join(REPO, "packages/env")));
    link("drizzle-orm", packageDir("drizzle-orm", db));
    link("postgres", packageDir("postgres", db));
    link("@types/bun", typesBun);
    link("bun-types", bunTypes);
    link("@types/node", packageDir("@types/node", bunTypes));
    link(`${SCOPE}/shared`, join(dir, "packages/shared"));
  }

  function typecheck(): { exitCode: number; output: string } {
    const config = join(dir, "tsconfig.client.json");
    writeFileSync(
      config,
      JSON.stringify({ extends: "./tsconfig.base.json", files: [CLIENT] }),
    );
    const result = Bun.spawnSync([TSC, "--noEmit", "-p", config], {
      cwd: dir,
    });
    return {
      exitCode: result.exitCode,
      output: `${result.stdout.toString()}${result.stderr.toString()}`,
    };
  }

  test(
    "typechecks, in the Bun and the Worker variant",
    async () => {
      await run(ctx, modulesByIds(DB_ONLY), {
        answers: { db: { noticeLogLevel: "info" } },
      });
      linkDependencies();
      expect(typecheck()).toEqual({ exitCode: 0, output: "" });

      writeFileSync(join(dir, CLIENT), workerDbClient(SCOPE, "info"));
      expect(typecheck()).toEqual({ exitCode: 0, output: "" });
    },
    TSC_TIMEOUT_MS,
  );
});

describe("upgrade renders the notice logging", () => {
  const OK = { stdout: "", stderr: "", exitCode: 0 };

  async function initOnDisk(answers: Record<string, Answers>): Promise<void> {
    const disk = await createCtx({
      cwd: dir,
      scope: SCOPE,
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
    await run(disk, modulesByIds(API), { answers });
  }

  async function plan(answers?: Record<string, Answers>) {
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    return await planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      answers,
    });
  }

  test("a client from before notice logging fast-forwards, and an answered level moves it", async () => {
    await initOnDisk({});
    const legacy = dbClientBeforeNotice(SCOPE);
    writeFileSync(join(dir, CLIENT), legacy);
    writeFileSync(join(dir, ".anbase/base", CLIENT), legacy);

    const upgraded = await plan();
    const client = upgraded.files.find((f) => f.path === CLIENT);
    expect(client?.status).toBe("fast-forward");
    expect(client?.write).toBe(dbClient(SCOPE, "debug"));

    writeFileSync(join(dir, CLIENT), dbClient(SCOPE, "debug"));
    writeFileSync(join(dir, ".anbase/base", CLIENT), dbClient(SCOPE, "debug"));
    const answered = await plan({ db: { noticeLogLevel: "silent" } });
    const changed = answered.files.filter((f) => f.status !== "unchanged");
    expect(changed.map((f) => [f.path, f.status])).toEqual([
      [CLIENT, "fast-forward"],
    ]);
    expect(changed[0]?.write).toBe(dbClient(SCOPE, "silent"));
  });
});
