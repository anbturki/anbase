import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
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
  revert,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  STORAGE_CLIENT_0_2,
  WORKER_STORAGE_CLIENT_0_2,
} from "../src/modules/storage/legacy-sources";
import { WORKER_STORAGE_CLIENT } from "../src/modules/storage/sources";
import { BINDING_NAME_PATTERN } from "../src/modules/workers";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

const WRANGLER = "apps/backend/wrangler.jsonc";
const BINDINGS = "apps/backend/src/lib/bindings.ts";
const DB_CLIENT = "packages/db/src/client.ts";
const DB_INDEX = "packages/db/src/index.ts";
const STORAGE = "apps/backend/src/lib/storage.ts";
const ENV_EXAMPLE = ".env.example";

const DEV_ID = "a".repeat(32);
const PRD_ID = "b".repeat(32);
const TOP_ID = "c".repeat(32);

const DEFAULT_DB_CLIENT = `import { createLazySingleton, createPostgresDb, logPostgresNotice } from "@anbase/db";
import { createLogger } from "@anbase/logger";
import { config } from "@demo/shared/config";
import * as schema from "./schemas";

// The singleton is a lazy proxy: importing this file never opens a
// connection, only the first property access does. The placeholder URL lets
// static tools (drizzle-kit, schema generators) import the module without
// DATABASE_URL; a real query against it fails with ECONNREFUSED instead.
const PLACEHOLDER_URL = "postgres://placeholder:placeholder@localhost:5432/placeholder";

// Server NOTICEs can quote query input, so they reach the logger as their
// severity, code and message only, never stdout.
const logger = createLogger({ name: "db", level: config.log.level });
const onNotice = logPostgresNotice(logger, { level: "debug" });

export const database = createLazySingleton(() =>
  createPostgresDb({
    url: config.database.url ?? PLACEHOLDER_URL,
    schema,
    onNotice,
  }),
);
`;

const DEFAULT_DB_INDEX = `export * from "./app";
export { database } from "./client";
export * from "./schemas";
`;

const DEFAULT_STORAGE = `import { loadEnv } from "@anbase/env";
import {
  createLazyStore,
  s3CompatibleStore,
  type WritableObjectStore,
} from "@anbase/storage";
import { z } from "zod";

function s3Env() {
  return loadEnv(
    z.object({
      S3_BUCKET: z.string(),
      S3_ENDPOINT: z.string(),
      S3_REGION: z.string().default("auto"),
      S3_ACCESS_KEY_ID: z.string(),
      S3_SECRET_ACCESS_KEY: z.string(),
    }),
  );
}

function s3Store(): WritableObjectStore {
  const env = s3Env();
  return s3CompatibleStore({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
}

// Built on first use, so a process that never touches storage needs no S3 settings.
export const storage = createLazyStore(s3Store);

/** Throws when an S3 setting is missing; call it at startup to fail there rather than on first use. */
export function assertStorageConfigured(): void {
  s3Env();
}
`;

const LOCAL_CONNECTION = `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=\${DATABASE_URL}`;

let dir: string;
let ctx: Ctx;

async function freshProject(): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-db-storage-workers-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
}

beforeEach(freshProject);

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function modules(extra: readonly BuiltInModuleId[] = []) {
  return modulesByIds([...API, ...extra, "backend-workers"]);
}

async function wrangler(): Promise<Record<string, unknown>> {
  return JSON.parse(await ctx.read(WRANGLER)) as Record<string, unknown>;
}

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function revertModule(id: BuiltInModuleId): Promise<void> {
  const module = resolveModule(id);
  if (!module) throw new Error(`no ${id} module`);
  await revert(ctx, module, { resolveModule });
}

async function envExampleLines(): Promise<string[]> {
  return (await ctx.read(ENV_EXAMPLE)).split("\n");
}

describe("db and storage without backend-workers", () => {
  test("write exactly what they wrote before", async () => {
    await run(ctx, modulesByIds([...API, "storage"]), {});
    expect(await ctx.read(DB_CLIENT)).toBe(DEFAULT_DB_CLIENT);
    expect(await ctx.read(DB_INDEX)).toBe(DEFAULT_DB_INDEX);
    expect(await ctx.read(STORAGE)).toBe(DEFAULT_STORAGE);
    expect(await ctx.read(ENV_EXAMPLE)).not.toContain("HYPERDRIVE");
    const db = JSON.parse(await ctx.read("packages/db/package.json")) as {
      scripts: Record<string, string>;
    };
    expect(db.scripts["db:migrate"]).toBe(
      "bun --env-file=../../.env run drizzle-kit migrate",
    );
  });
});

describe("db on the backend Worker", () => {
  test("without Hyperdrive ids, each request opens its own client on DATABASE_URL", async () => {
    await run(ctx, modules(), {});

    const client = await ctx.read(DB_CLIENT);
    expect(client).toContain(
      "export const database = createRequestScopedPostgresDb({",
    );
    expect(client).toContain(
      "fallback: () => ({ url: databaseUrl(), schema }),",
    );
    expect(client).toContain(
      "const WORKER_CONNECTION = { max: 5, fetch_types: false };",
    );
    expect(await ctx.read(DB_INDEX)).toBe(
      'export * from "./app";\nexport { database, runWithDatabase } from "./client";\nexport * from "./schemas";\n',
    );
    const bindings = await ctx.read(BINDINGS);
    expect(bindings).toContain('import { runWithDatabase } from "@demo/db";\n');
    expect(bindings).toContain(
      "composeWorkerArounds(\n  (next) => runWithDatabase(next),\n);",
    );
    expect(bindings).not.toContain("HYPERDRIVE");
    expect((await wrangler()).hyperdrive).toBeUndefined();
    expect(await ctx.read(ENV_EXAMPLE)).not.toContain("HYPERDRIVE");
    expect(ctx.recorded).toContainEqual({
      cmd: "bun",
      args: ["add", "@demo/db@workspace:*"],
      cwd: join(dir, "apps/backend"),
    });
  });

  test("ids per environment bind Hyperdrive there, and the top level stays on DATABASE_URL", async () => {
    await run(ctx, modules(), {
      answers: {
        db: { hyperdriveIds: `dev:${DEV_ID},prd:${PRD_ID}` },
        "backend-workers": { environments: "dev,prd" },
      },
    });

    const config = await wrangler();
    expect(config.hyperdrive).toBeUndefined();
    expect(config.env).toEqual({
      dev: { hyperdrive: [{ binding: "HYPERDRIVE", id: DEV_ID }] },
      prd: { hyperdrive: [{ binding: "HYPERDRIVE", id: PRD_ID }] },
    });
    const bindings = await ctx.read(BINDINGS);
    expect(bindings).toContain(
      "  HYPERDRIVE: { readonly connectionString: string } | undefined;\n",
    );
    expect(bindings).toContain(
      'import { composeWorkerArounds, type WorkerAround, workerEnv } from "@anbase/elysia";\nimport { runWithDatabase } from "@demo/db";\n',
    );
    expect(bindings).toContain(
      "(next) => runWithDatabase(next, workerEnv<WorkerBindings>().HYPERDRIVE),",
    );
    expect(await envExampleLines()).toContain(LOCAL_CONNECTION);
  });

  test("a bare id binds the top-level Worker, under the binding name answered", async () => {
    await run(ctx, modules(), {
      answers: { db: { hyperdriveBinding: "PG", hyperdriveIds: TOP_ID } },
    });

    expect((await wrangler()).hyperdrive).toEqual([
      { binding: "PG", id: TOP_ID },
    ]);
    const bindings = await ctx.read(BINDINGS);
    expect(bindings).toContain(
      "  PG: { readonly connectionString: string };\n",
    );
    expect(bindings).toContain("workerEnv<WorkerBindings>().PG)");
    expect(await envExampleLines()).toContain(
      `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_PG=\${DATABASE_URL}`,
    );
  });

  test("db applied after backend-workers ends up the same", async () => {
    const answers = {
      db: { hyperdriveIds: `dev:${DEV_ID}` },
      "backend-workers": { environments: "dev" },
    };
    await run(ctx, modules(), { answers });
    const expected = await Promise.all(
      [WRANGLER, BINDINGS, DB_CLIENT, DB_INDEX].map((path) => ctx.read(path)),
    );
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    await run(
      ctx,
      modulesByIds([...API.filter((id) => id !== "db"), "backend-workers"]),
      {
        answers,
      },
    );
    await run(ctx, modules(), { answers, skipApplied: true });
    const actual = await Promise.all(
      [WRANGLER, BINDINGS, DB_CLIENT, DB_INDEX].map((path) => ctx.read(path)),
    );
    expect(actual).toEqual(expected);
    expect(await envExampleLines()).toContain(LOCAL_CONNECTION);
  });

  test("removing backend-workers restores the Bun client and retires the local connection", async () => {
    await run(ctx, modules(), {
      answers: { db: { hyperdriveIds: TOP_ID } },
    });
    await revertModule("backend-workers");

    expect(await ctx.read(DB_CLIENT)).toBe(DEFAULT_DB_CLIENT);
    expect(await ctx.read(DB_INDEX)).toBe(DEFAULT_DB_INDEX);
    expect(await envExampleLines()).toContain(`# ${LOCAL_CONNECTION}`);
  });

  test("removing db drops its binding and layer from the Worker", async () => {
    await run(ctx, modules(), {
      answers: { db: { hyperdriveIds: TOP_ID } },
    });
    await ctx.patchPkg("apps/backend", (pkg) => {
      pkg.dependencies = { ...pkg.dependencies, "@demo/db": "workspace:*" };
    });
    await revertModule("db");

    expect((await wrangler()).hyperdrive).toBeUndefined();
    expect(await ctx.read(BINDINGS)).not.toContain("runWithDatabase");
    expect(await envExampleLines()).toContain(`# ${LOCAL_CONNECTION}`);
    expect(ctx.recorded).toContainEqual({
      cmd: "bun",
      args: ["remove", "@demo/db"],
      cwd: join(dir, "apps/backend"),
    });
  });

  test("without Hyperdrive ids, wiring the Worker warns that each request connects directly", async () => {
    const warnings: string[] = [];
    ctx.log.warn = (message: string) => {
      warnings.push(message);
    };
    await run(ctx, modules(), {});
    expect(warnings).toContain(
      "db: no hyperdriveIds, so every backend Worker request opens its own Postgres connection to DATABASE_URL, with no pooling. Bind Hyperdrive with anbase upgrade db --answer db.hyperdriveIds=<env>:<id> --apply.",
    );

    warnings.length = 0;
    rmSync(dir, { recursive: true, force: true });
    await freshProject();
    ctx.log.warn = (message: string) => {
      warnings.push(message);
    };
    await run(ctx, modules(), { answers: { db: { hyperdriveIds: TOP_ID } } });
    expect(warnings.join("\n")).not.toContain("no hyperdriveIds");
  });

  test("an edited client is left as it is", async () => {
    await run(ctx, modulesByIds([...API]), {});
    const edited = `${DEFAULT_DB_CLIENT}// ours\n`;
    await ctx.write(DB_CLIENT, edited, { overwrite: true });
    await run(ctx, modules(), { skipApplied: true });
    expect(await ctx.read(DB_CLIENT)).toBe(edited);
  });

  test.each([
    [
      { hyperdriveIds: "abc" },
      {},
      "hyperdriveIds must be a comma-separated list",
    ],
    [{ hyperdriveIds: "A".repeat(32) }, {}, "hyperdriveIds must be"],
    [{ hyperdriveBinding: "1PG" }, {}, "hyperdriveBinding must be letters"],
    [
      { hyperdriveBinding: "__proto__" },
      {},
      "hyperdriveBinding must be letters",
    ],
    [
      { hyperdriveIds: `dev:${DEV_ID},dev:${PRD_ID}` },
      { environments: "dev" },
      "hyperdriveIds lists dev twice",
    ],
    [
      { hyperdriveIds: `${DEV_ID},${PRD_ID}` },
      {},
      "hyperdriveIds lists the top-level Worker twice",
    ],
    [
      { hyperdriveIds: `stg:${DEV_ID}` },
      { environments: "dev" },
      "names stg, which is not one of backend-workers.environments (dev)",
    ],
    [
      { hyperdriveIds: `dev:${DEV_ID}` },
      {},
      "names dev, which is not one of backend-workers.environments (none)",
    ],
    [
      { hyperdriveIds: `dev:${DEV_ID}` },
      { environments: "dev,prd" },
      "hyperdriveIds has no entry for the prd environment",
    ],
  ])("db rejects %p before writing anything", async (db, workers, message) => {
    await run(
      ctx,
      modulesByIds([...API.filter((id) => id !== "db"), "backend-workers"]),
      {
        answers: { "backend-workers": workers },
      },
    );
    const installs = ctx.recorded.length;
    await expect(
      run(ctx, modules(), { answers: { db }, skipApplied: true }),
    ).rejects.toThrow(message);
    expect(await ctx.exists(DB_CLIENT)).toBe(false);
    expect(ctx.recorded.length).toBe(installs);
  });
});

describe("storage on the backend Worker", () => {
  test("buckets per environment bind R2 there, inside the db layer", async () => {
    await run(ctx, modules(["storage"]), {
      answers: {
        storage: { r2Buckets: "dev:files-dev,prd:files-prd" },
        "backend-workers": { environments: "dev,prd" },
      },
    });

    const config = await wrangler();
    expect(config.r2_buckets).toBeUndefined();
    expect(config.env).toEqual({
      dev: { r2_buckets: [{ binding: "BUCKET", bucket_name: "files-dev" }] },
      prd: { r2_buckets: [{ binding: "BUCKET", bucket_name: "files-prd" }] },
    });
    const bindings = await ctx.read(BINDINGS);
    expect(bindings).toContain(
      'import { type R2BucketLike } from "@anbase/storage";\n',
    );
    expect(bindings).toContain('import { runWithBucket } from "./storage";\n');
    expect(bindings).toContain("  BUCKET: R2BucketLike | undefined;\n");
    expect(bindings).toContain(
      "composeWorkerArounds(\n  (next) => runWithDatabase(next),\n  (next) => runWithBucket(next, workerEnv<WorkerBindings>().BUCKET),\n);",
    );
    const storage = await ctx.read(STORAGE);
    expect(storage).toContain("export function runWithBucket<T>(");
    expect(storage).toContain(
      "const scoped = createRequestScopedStore({ fallback: s3Store });\n\nexport const storage = scoped.store;\n",
    );
    expect(storage).toContain(
      "return scoped.runWithStore(r2BindingStore(bucket), fn);",
    );
    expect(storage).not.toContain("AsyncLocalStorage");
  });

  test("a bare bucket under its own binding name binds the top level", async () => {
    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Binding: "FILES", r2Buckets: "uploads" } },
    });
    expect((await wrangler()).r2_buckets).toEqual([
      { binding: "FILES", bucket_name: "uploads" },
    ]);
    expect(await ctx.read(BINDINGS)).toContain("  FILES: R2BucketLike;\n");
  });

  test("without buckets the Worker gets no R2 binding and no layer", async () => {
    await run(ctx, modules(["storage"]), {});
    expect((await wrangler()).r2_buckets).toBeUndefined();
    expect(await ctx.read(BINDINGS)).not.toContain("runWithBucket");
    expect(await ctx.read(STORAGE)).toContain(
      "export function runWithBucket<T>(",
    );
  });

  test("removing backend-workers restores the S3-only store", async () => {
    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "uploads" } },
    });
    await revertModule("backend-workers");
    expect(await ctx.read(STORAGE)).toBe(DEFAULT_STORAGE);
  });

  for (const [name, legacy] of Object.entries({
    "plain store": STORAGE_CLIENT_0_2,
    "Worker store": WORKER_STORAGE_CLIENT_0_2,
  })) {
    test(`a ${name} still as storage 0.2.0 generated it is switched in both directions`, async () => {
      await run(ctx, modulesByIds([...API, "storage"]), {});
      await ctx.write(STORAGE, legacy, { overwrite: true });
      await run(ctx, modules(), { skipApplied: true, resolveModule });
      expect(await ctx.read(STORAGE)).toBe(WORKER_STORAGE_CLIENT);

      await ctx.write(STORAGE, legacy, { overwrite: true });
      await revertModule("backend-workers");
      expect(await ctx.read(STORAGE)).toBe(DEFAULT_STORAGE);
    });
  }

  test("storage applied after backend-workers binds its bucket", async () => {
    await run(ctx, modules(), {});
    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "uploads" } },
      skipApplied: true,
    });
    expect((await wrangler()).r2_buckets).toEqual([
      { binding: "BUCKET", bucket_name: "uploads" },
    ]);
    expect(await ctx.read(STORAGE)).toContain("runWithBucket");
  });

  test("r2Jurisdiction sets each bucket's jurisdiction; a bare one covers every environment without its own", async () => {
    await run(ctx, modules(["storage"]), {
      answers: {
        storage: {
          r2Buckets: "uploads,dev:files-dev,prd:files-prd",
          r2Jurisdiction: "eu,prd:fedramp",
        },
        "backend-workers": { environments: "dev,prd" },
      },
    });
    const config = await wrangler();
    expect(config.r2_buckets).toEqual([
      { binding: "BUCKET", bucket_name: "uploads", jurisdiction: "eu" },
    ]);
    expect(config.env).toEqual({
      dev: {
        r2_buckets: [
          { binding: "BUCKET", bucket_name: "files-dev", jurisdiction: "eu" },
        ],
      },
      prd: {
        r2_buckets: [
          {
            binding: "BUCKET",
            bucket_name: "files-prd",
            jurisdiction: "fedramp",
          },
        ],
      },
    });
  });

  test("an environment-only r2Jurisdiction leaves the rest at R2's default", async () => {
    await run(ctx, modules(["storage"]), {
      answers: {
        storage: {
          r2Buckets: "dev:files-dev,prd:files-prd",
          r2Jurisdiction: "prd:eu",
        },
        "backend-workers": { environments: "dev,prd" },
      },
    });
    const env = (await wrangler()).env as Record<string, unknown>;
    expect(env.dev).toEqual({
      r2_buckets: [{ binding: "BUCKET", bucket_name: "files-dev" }],
    });
    expect(env.prd).toEqual({
      r2_buckets: [
        { binding: "BUCKET", bucket_name: "files-prd", jurisdiction: "eu" },
      ],
    });
  });

  test("a binding name db already uses is rejected", async () => {
    await expect(
      run(ctx, modules(["storage"]), {
        answers: {
          db: { hyperdriveBinding: "BUCKET", hyperdriveIds: TOP_ID },
          storage: { r2Buckets: "uploads" },
        },
      }),
    ).rejects.toThrow("Worker binding BUCKET is declared twice.");
  });

  test.each([
    [{ r2Buckets: "ab" }, {}, "r2Buckets must be"],
    [{ r2Buckets: "-files" }, {}, "r2Buckets must be"],
    [{ r2Binding: "my-bucket" }, {}, "r2Binding must be letters"],
    [{ r2Binding: "constructor" }, {}, "r2Binding must be letters"],
    [{ r2Jurisdiction: "apac" }, {}, "r2Jurisdiction must be"],
    [
      { r2Jurisdiction: "eu,us" },
      {},
      "r2Jurisdiction lists the top-level Worker twice",
    ],
    [
      { r2Jurisdiction: "stg:eu" },
      { environments: "dev" },
      "r2Jurisdiction names stg, which is not one of backend-workers.environments (dev)",
    ],
    [
      { r2Buckets: "dev:files" },
      { environments: "dev,prd" },
      "r2Buckets has no entry for the prd environment",
    ],
  ])(
    "storage rejects %p before writing anything",
    async (storage, workers, message) => {
      await run(ctx, modules(), { answers: { "backend-workers": workers } });
      const installs = ctx.recorded.length;
      await expect(
        run(ctx, modules(["storage"]), {
          answers: { storage },
          skipApplied: true,
        }),
      ).rejects.toThrow(message);
      expect(await ctx.exists(STORAGE)).toBe(false);
      expect(ctx.recorded.length).toBe(installs);
    },
  );
});

describe("binding names", () => {
  test.each([
    ["HYPERDRIVE", true],
    ["_private", true],
    ["__proto__x", true],
    ["constructors", true],
    ["prototype_db", true],
    ["__proto__", false],
    ["constructor", false],
    ["prototype", false],
    ["1PG", false],
  ])("%p is valid: %p", (name, valid) => {
    expect(BINDING_NAME_PATTERN.test(name)).toBe(valid);
  });
});

describe("biome-stable Workers variants", () => {
  // Rewriting them back on revert compares them byte for byte after init's
  // biome pass.
  test("biome leaves the Workers client and store as generated", async () => {
    await run(ctx, modules(["storage"]), {});
    const files = [DB_CLIENT, DB_INDEX, STORAGE];
    const before = await Promise.all(files.map((path) => ctx.read(path)));
    const biome = Bun.spawnSync(
      [
        require.resolve("@biomejs/biome/bin/biome"),
        "check",
        "--write",
        ...files,
      ],
      { cwd: dir },
    );
    expect(biome.stderr.toString()).not.toContain("error");
    const after = await Promise.all(files.map((path) => ctx.read(path)));
    expect(after).toEqual(before);
  });
});

describe("upgrade renders the Worker bindings", () => {
  const OK = { stdout: "", stderr: "", exitCode: 0 };

  async function initOnDisk(answers: Record<string, Answers>): Promise<void> {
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
    await run(disk, modules(["storage"]), { answers });
  }

  test("a fresh project renders unchanged, and Hyperdrive ids fast-forward the Worker files", async () => {
    await initOnDisk({ "backend-workers": { environments: "dev" } });
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
    });
    expect(plan.files.filter((f) => f.status !== "unchanged")).toEqual([]);

    const answered = await planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      answers: {
        db: { hyperdriveIds: `dev:${DEV_ID}` },
        storage: { r2Buckets: "dev:files-dev" },
      },
    });
    const changed = answered.files.filter((f) => f.status !== "unchanged");
    expect(changed.map((f) => [f.path, f.status]).sort()).toEqual([
      [BINDINGS, "fast-forward"],
      [WRANGLER, "fast-forward"],
    ]);
    const config = JSON.parse(
      changed.find((f) => f.path === WRANGLER)?.write ?? "{}",
    );
    expect(config.env).toEqual({
      dev: {
        hyperdrive: [{ binding: "HYPERDRIVE", id: DEV_ID }],
        r2_buckets: [{ binding: "BUCKET", bucket_name: "files-dev" }],
      },
    });
    const envExample = answered.patched.find((f) => f.path === ENV_EXAMPLE);
    expect(envExample?.write).toContain(LOCAL_CONNECTION);
  });
});
