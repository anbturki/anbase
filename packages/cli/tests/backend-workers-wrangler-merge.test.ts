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
  DEFAULT_KEY_LAYOUT,
  planUpgrade,
  readManifest,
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

const WRANGLER = "apps/backend/wrangler.jsonc";
const DEV_ID = "a".repeat(32);
// Hand edits keep the file's own indentation, the edit layer's default.
const INDENT = DEFAULT_KEY_LAYOUT.indent;

// What a project adds by hand after scaffolding: none of it is anbase's.
const PROJECT_KEYS = {
  routes: [{ pattern: "api.example.com/*", zone_name: "example.com" }],
  vars: { FEATURE: "on" },
  kv_namespaces: [{ binding: "SESSIONS", id: "0".repeat(32) }],
  triggers: { crons: ["*/5 * * * *"] },
};
const PROJECT_DEV_KEYS = {
  vars: { FEATURE: "off" },
  routes: [{ pattern: "dev-api.example.com/*", zone_name: "example.com" }],
};

let dir: string;
let ctx: Ctx;
let warnings: string[];

async function projectCtx(target: "render" | "disk"): Promise<Ctx> {
  const created = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target,
    log: createLogger({ quiet: true }),
  });
  created.log.warn = (message: string) => {
    warnings.push(message);
  };
  return created;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-wrangler-merge-"));
  warnings = [];
  ctx = await projectCtx("render");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function modules(extra: readonly BuiltInModuleId[] = []) {
  return modulesByIds([...API, ...extra, "backend-workers"]);
}

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function revertModule(id: BuiltInModuleId): Promise<void> {
  const module = resolveModule(id);
  if (!module) throw new Error(`no ${id} module`);
  await revert(ctx, module, { resolveModule });
}

// Written past the ctx, as an editor would, so no module is credited with it.
function handEdit(content: string): void {
  writeFileSync(join(dir, WRANGLER), content);
}

async function wrangler(): Promise<Record<string, unknown>> {
  return Bun.JSONC.parse(await ctx.read(WRANGLER)) as Record<string, unknown>;
}

async function addProjectKeys(): Promise<void> {
  const config = await wrangler();
  const env = config.env as Record<string, Record<string, unknown>>;
  const edited = {
    ...config,
    compatibility_flags: ["nodejs_compat", "streams_enable_constructors"],
    observability: { enabled: true, head_sampling_rate: 0.1 },
    ...PROJECT_KEYS,
    env: {
      ...env,
      dev: { ...env.dev, ...PROJECT_DEV_KEYS },
      staging: { vars: { FEATURE: "maybe" } },
    },
  };
  handEdit(`${JSON.stringify(edited, null, INDENT)}\n`);
}

function expectProjectKeys(config: Record<string, unknown>): void {
  expect(config).toMatchObject(PROJECT_KEYS);
  expect(config.compatibility_flags).toEqual([
    "nodejs_compat",
    "streams_enable_constructors",
  ]);
  expect(config.observability).toEqual({
    enabled: true,
    head_sampling_rate: 0.1,
  });
  const env = config.env as Record<string, Record<string, unknown>>;
  expect(env.dev).toMatchObject(PROJECT_DEV_KEYS);
  expect(env.staging).toEqual({ vars: { FEATURE: "maybe" } });
}

const ANSWERS = {
  db: { hyperdriveIds: `dev:${DEV_ID}` },
  "backend-workers": { environments: "dev" },
};

describe("wrangler.jsonc keeps what the project added", () => {
  test("storage apply and revert, then db revert, change only anbase's keys", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    await addProjectKeys();

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "dev:files-dev" } },
      skipApplied: true,
    });
    let config = await wrangler();
    expectProjectKeys(config);
    let dev = (config.env as Record<string, Record<string, unknown>>).dev;
    expect(dev?.hyperdrive).toEqual([{ binding: "HYPERDRIVE", id: DEV_ID }]);
    expect(dev?.r2_buckets).toEqual([
      { binding: "BUCKET", bucket_name: "files-dev" },
    ]);

    await revertModule("storage");
    config = await wrangler();
    expectProjectKeys(config);
    dev = (config.env as Record<string, Record<string, unknown>>).dev;
    expect(dev?.r2_buckets).toBeUndefined();
    expect(dev?.hyperdrive).toEqual([{ binding: "HYPERDRIVE", id: DEV_ID }]);

    await revertModule("db");
    config = await wrangler();
    expectProjectKeys(config);
    dev = (config.env as Record<string, Record<string, unknown>>).dev;
    expect(dev?.hyperdrive).toBeUndefined();
    expect(Object.keys(dev ?? {})).toEqual(["vars", "routes"]);
  });

  test("project keys keep their place; a new anbase key goes after the anbase key before it", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    const config = await wrangler();
    const edited = { ...config, routes: PROJECT_KEYS.routes };
    handEdit(`${JSON.stringify(edited, null, INDENT)}\n`);

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "uploads,dev:files-dev" } },
      skipApplied: true,
    });
    const rewritten = await wrangler();
    expect(Object.keys(rewritten)).toEqual([
      "$schema",
      "name",
      "main",
      "compatibility_date",
      "compatibility_flags",
      "workers_dev",
      "preview_urls",
      "observability",
      "r2_buckets",
      "env",
      "routes",
    ]);
    const env = rewritten.env as Record<string, Record<string, unknown>>;
    expect(Object.keys(env.dev ?? {})).toEqual(["hyperdrive", "r2_buckets"]);
  });

  test("a new first key goes before the keys the file has", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    const { $schema: _schema, ...rest } = await wrangler();
    handEdit(`${JSON.stringify(rest, null, INDENT)}\n`);

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "uploads,dev:files-dev" } },
      skipApplied: true,
    });
    expect(Object.keys(await wrangler())[0]).toBe("$schema");
  });

  test("a rewrite that changes nothing leaves the file byte for byte, comments included", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    const commented = (await ctx.read(WRANGLER)).replace(
      "{\n",
      "{\n\t// deployed by CI\n",
    );
    handEdit(commented);

    await run(ctx, modulesByIds([...API, "backend-workers"]), {
      forceIds: new Set(["backend-workers"]),
      skipApplied: true,
      answers: ANSWERS,
    });
    expect(await ctx.read(WRANGLER)).toBe(commented);
    expect(warnings.join("\n")).not.toContain("comments are dropped");
  });

  test("an edit of a commented file keeps its comments, keys and layout", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    const commented = (await ctx.read(WRANGLER))
      .replace(
        "{\n",
        '{\n  // deployed by CI\n  "vars": { "FEATURE": "on" }, // flags\n',
      )
      .replace('"env": {', '/* per environment */\n  "env": {');
    handEdit(commented);

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "dev:files-dev" } },
      skipApplied: true,
    });
    const text = await ctx.read(WRANGLER);
    expect(text).toContain(
      '  // deployed by CI\n  "vars": { "FEATURE": "on" }, // flags\n',
    );
    expect(text).toContain('/* per environment */\n  "env": {');
    expect(text).toContain(
      '"hyperdrive": [\n        {\n          "binding": "HYPERDRIVE",\n          "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"\n        }\n      ],\n      "r2_buckets": [\n        {\n          "binding": "BUCKET",\n          "bucket_name": "files-dev"\n        }\n      ]',
    );
    expect((await wrangler()).vars).toEqual({ FEATURE: "on" });
    expect(warnings.join("\n")).not.toContain("comments are dropped");
  });

  test("an edit keeps the indentation the project's formatter left", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    handEdit(`${JSON.stringify(await wrangler(), null, "\t")}\n`);

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "dev:files-dev" } },
      skipApplied: true,
    });
    const rewritten = await ctx.read(WRANGLER);
    expect(rewritten).toBe(`${JSON.stringify(await wrangler(), null, "\t")}\n`);
    expect(rewritten).toContain('\n\t"name": "demo-backend",');
  });

  test("a new file uses the edit layer's default indent", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    expect(await ctx.read(WRANGLER)).toContain(
      `\n${DEFAULT_KEY_LAYOUT.indent}"name": "demo-backend",`,
    );
  });

  test("a file the edit layer cannot edit exactly is rewritten whole, saying the comments went", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    const duplicated = (await ctx.read(WRANGLER)).replace(
      "{\n",
      '{\n  // deployed by CI\n  "vars": { "A": "1" },\n  "vars": { "FEATURE": "on" },\n',
    );
    handEdit(duplicated);

    await run(ctx, modules(["storage"]), {
      answers: { storage: { r2Buckets: "dev:files-dev" } },
      skipApplied: true,
    });
    expect((await wrangler()).vars).toEqual({ FEATURE: "on" });
    expect(warnings).toContain(
      `${WRANGLER} is rewritten as plain JSON, so its comments are dropped; every key it had is kept.`,
    );
  });

  test("an unparseable file is refused with the fix, not overwritten", async () => {
    await run(ctx, modules(), { answers: ANSWERS });
    handEdit("{ not json");
    await expect(
      run(ctx, modules(["storage"]), {
        answers: { storage: { r2Buckets: "dev:files-dev" } },
        skipApplied: true,
      }),
    ).rejects.toThrow(`${WRANGLER} is not valid JSONC`);
    expect(await ctx.read(WRANGLER)).toBe("{ not json");
  });

  test("a dropped service leaves an env block the answers never listed as the project wrote it", async () => {
    const answers = { environments: "dev", services: "AUTH=auth-api" };
    await run(ctx, modules(), {
      answers: { ...ANSWERS, "backend-workers": answers },
    });
    const own =
      '"staging": { "services": [{ "binding": "AUTH", "service": "auth-staging" }] },';
    handEdit((await ctx.read(WRANGLER)).replace('"env": {', `"env": { ${own}`));

    await resolveModule("backend-workers")?.apply(ctx, { environments: "dev" });

    expect(await wrangler()).toMatchObject({
      env: {
        staging: { services: [{ binding: "AUTH", service: "auth-staging" }] },
      },
    });
    expect(await wrangler()).not.toHaveProperty(["env", "dev", "services"]);
  });

  test("a project's own service bindings stay, and a service the answer dropped goes", async () => {
    const answers = { environments: "dev", services: "AUTH=auth-api" };
    await run(ctx, modules(), {
      answers: { ...ANSWERS, "backend-workers": answers },
    });
    const queue = '{ "binding": "QUEUE", "service": "queue-api" }';
    const edited = (await ctx.read(WRANGLER)).replaceAll(
      '"services": [',
      `"services": [${queue},`,
    );
    handEdit(edited);

    const module = resolveModule("backend-workers");
    await module?.apply(ctx, { environments: "dev", services: "MAIL=mailer" });

    const queueEntry = { binding: "QUEUE", service: "queue-api" };
    expect(await wrangler()).toMatchObject({
      services: [queueEntry, { binding: "MAIL", service: "mailer" }],
      env: {
        dev: {
          services: [queueEntry, { binding: "MAIL", service: "mailer-dev" }],
        },
      },
    });
  });
});

describe("wrangler.jsonc keeps the project's own Hyperdrive and R2 entries", () => {
  const OWN_BUCKET = { binding: "ASSETS", bucket_name: "assets" };
  const OWN_HYPERDRIVE = { binding: "ANALYTICS", id: "b".repeat(32) };
  const NEXT_ID = "c".repeat(32);
  const OWN_COMMENT = "// static assets, ours";
  const BUCKETS = { storage: { r2Buckets: "uploads,dev:files-dev" } };

  // Each list the project's entry joins gains it first, as a hand edit would.
  function withOwnEntries(text: string): string {
    return text
      .replaceAll(
        '"r2_buckets": [',
        `"r2_buckets": [${JSON.stringify(OWN_BUCKET)}, ${OWN_COMMENT}\n`,
      )
      .replaceAll(
        '"hyperdrive": [',
        `"hyperdrive": [${JSON.stringify(OWN_HYPERDRIVE)},`,
      );
  }

  async function scaffoldWithOwnEntries(): Promise<void> {
    await run(ctx, modules(["storage"]), {
      answers: { ...ANSWERS, ...BUCKETS },
    });
    handEdit(withOwnEntries(await ctx.read(WRANGLER)));
  }

  async function reapply(id: BuiltInModuleId, answers: Answers): Promise<void> {
    await run(ctx, modules(["storage"]), {
      forceIds: new Set([id]),
      skipApplied: true,
      answers: { [id]: answers },
    });
  }

  async function devBlock(): Promise<Record<string, unknown>> {
    const env = (await wrangler()).env as Record<
      string,
      Record<string, unknown>
    >;
    return env.dev ?? {};
  }

  test("a rewrite of anbase's entries keeps the project's own beside them", async () => {
    await scaffoldWithOwnEntries();

    await reapply("storage", { r2Buckets: "uploads,dev:files-next" });
    await reapply("db", { hyperdriveIds: `dev:${NEXT_ID}` });

    const text = await ctx.read(WRANGLER);
    expect(text.split(OWN_COMMENT).length).toBe(3);
    expect((await wrangler()).r2_buckets).toEqual([
      OWN_BUCKET,
      { binding: "BUCKET", bucket_name: "uploads" },
    ]);
    const dev = await devBlock();
    expect(dev.r2_buckets).toEqual([
      OWN_BUCKET,
      { binding: "BUCKET", bucket_name: "files-next" },
    ]);
    expect(dev.hyperdrive).toEqual([
      OWN_HYPERDRIVE,
      { binding: "HYPERDRIVE", id: NEXT_ID },
    ]);
  });

  test("removing storage and db drops only anbase's entries", async () => {
    await scaffoldWithOwnEntries();

    await revertModule("storage");
    expect((await wrangler()).r2_buckets).toEqual([OWN_BUCKET]);
    expect((await devBlock()).r2_buckets).toEqual([OWN_BUCKET]);

    await revertModule("db");
    expect((await devBlock()).hyperdrive).toEqual([OWN_HYPERDRIVE]);
  });

  test("a renamed binding replaces anbase's old entry, and the project's stays", async () => {
    await scaffoldWithOwnEntries();

    await reapply("storage", { ...BUCKETS.storage, r2Binding: "FILES" });
    await reapply("db", { ...ANSWERS.db, hyperdriveBinding: "POOL" });

    expect((await wrangler()).r2_buckets).toEqual([
      OWN_BUCKET,
      { binding: "FILES", bucket_name: "uploads" },
    ]);
    const dev = await devBlock();
    expect(dev.r2_buckets).toEqual([
      OWN_BUCKET,
      { binding: "FILES", bucket_name: "files-dev" },
    ]);
    expect(dev.hyperdrive).toEqual([
      OWN_HYPERDRIVE,
      { binding: "POOL", id: DEV_ID },
    ]);
  });

  test("answers that stop binding a Worker drop anbase's entry there", async () => {
    await scaffoldWithOwnEntries();

    await reapply("storage", { r2Buckets: "dev:files-dev" });
    expect((await wrangler()).r2_buckets).toEqual([OWN_BUCKET]);
    expect((await devBlock()).r2_buckets).toEqual([
      OWN_BUCKET,
      { binding: "BUCKET", bucket_name: "files-dev" },
    ]);

    await reapply("storage", { r2Buckets: "" });
    await reapply("db", { hyperdriveIds: "" });
    const dev = await devBlock();
    expect(dev.r2_buckets).toEqual([OWN_BUCKET]);
    expect(dev.hyperdrive).toEqual([OWN_HYPERDRIVE]);
  });

  test("an env block backend-workers does not list keeps an entry under anbase's name", async () => {
    await scaffoldWithOwnEntries();
    const staging =
      '"staging": { "r2_buckets": [{ "binding": "BUCKET", "bucket_name": "staging" }] },';
    handEdit(
      (await ctx.read(WRANGLER)).replace('"env": {', `"env": { ${staging}`),
    );

    await revertModule("storage");

    expect(await wrangler()).toMatchObject({
      env: {
        staging: {
          r2_buckets: [{ binding: "BUCKET", bucket_name: "staging" }],
        },
      },
    });
  });
});

describe("wrangler.jsonc $schema follows the wrangler install", () => {
  test("the member's own install, and the workspace root's under the hoisted linker", async () => {
    await run(ctx, modules(), {});
    expect((await wrangler()).$schema).toBe(
      "node_modules/wrangler/config-schema.json",
    );

    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-wrangler-merge-"));
    ctx = await projectCtx("render");
    await ctx.write("node_modules/wrangler/config-schema.json", "{}");
    await run(ctx, modules(), {});
    expect((await wrangler()).$schema).toBe(
      "../../node_modules/wrangler/config-schema.json",
    );
  });
});

describe("upgrade merges wrangler.jsonc with the project's keys", () => {
  const OK = { stdout: "", stderr: "", exitCode: 0 };

  async function initOnDisk(
    answers: Record<string, Answers>,
    extra: readonly BuiltInModuleId[] = [],
  ): Promise<void> {
    const disk = await projectCtx("disk");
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
    await run(disk, modules(extra), { answers });
  }

  async function plan(answers?: Record<string, Answers>) {
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    return planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      answers,
    });
  }

  test("hand-added keys stay unchanged, and an answer merges in beside them", async () => {
    await initOnDisk(ANSWERS);
    ctx = await projectCtx("disk");
    await addProjectKeys();

    const untouched = await plan();
    expect(untouched.files.find((f) => f.path === WRANGLER)?.status).toBe(
      "unchanged",
    );

    const answered = await plan({
      "backend-workers": { environments: "dev", workersDev: true },
    });
    const file = answered.files.find((f) => f.path === WRANGLER);
    expect(file?.status).toBe("merged");
    const merged = Bun.JSONC.parse(file?.write ?? "{}") as Record<
      string,
      unknown
    >;
    expectProjectKeys(merged);
    expect(merged.workers_dev).toBe(true);
  });

  test("after a sibling rewrote a hand-edited file, upgrade still merges it cleanly", async () => {
    // The bucket is all env.dev holds, so removing it collapses the block.
    await initOnDisk(
      {
        "backend-workers": { environments: "dev" },
        storage: { r2Buckets: "dev:files-dev" },
      },
      ["storage"],
    );
    ctx = await projectCtx("disk");
    const config = await wrangler();
    const edited = { ...config, ...PROJECT_KEYS };
    handEdit(`${JSON.stringify(edited, null, INDENT)}\n`);
    await revertModule("storage");

    const file = (await plan()).files.find((f) => f.path === WRANGLER);
    expect(file?.status).not.toBe("conflict");
    const local = await wrangler();
    expect(local).toMatchObject(PROJECT_KEYS);
    const env = local.env as Record<string, Record<string, unknown>>;
    expect(env.dev?.r2_buckets).toBeUndefined();
  });

  test("upgrade keeps a project's own bucket beside anbase's changed entry", async () => {
    const answers = { ...ANSWERS, storage: { r2Buckets: "dev:files-dev" } };
    await initOnDisk(answers, ["storage"]);
    ctx = await projectCtx("disk");
    const own = { binding: "ASSETS", bucket_name: "assets" };
    const text = await ctx.read(WRANGLER);
    const entry = `${JSON.stringify(own)},`;
    handEdit(text.replace('"r2_buckets": [', `"r2_buckets": [${entry}`));

    const untouched = await plan();
    expect(untouched.files.find((f) => f.path === WRANGLER)?.status).toBe(
      "unchanged",
    );
    const moved = await plan({ storage: { r2Buckets: "dev:files-next" } });
    const file = moved.files.find((f) => f.path === WRANGLER);
    expect(file?.status).toBe("merged");
    const merged = Bun.JSONC.parse(file?.write ?? "{}") as Record<
      string,
      unknown
    >;
    const env = merged.env as Record<string, Record<string, unknown>>;
    expect(env.dev?.r2_buckets).toEqual([
      own,
      { binding: "BUCKET", bucket_name: "files-next" },
    ]);
  });

  // The line merge overlaps (both add at the end of env.dev), so the upgrade
  // merges key by key against the stored base: different keys, no conflict.
  test("an answer adding a key where the project added one merges key by key", async () => {
    await initOnDisk(ANSWERS);
    ctx = await projectCtx("disk");
    await addProjectKeys();

    const answered = await plan({
      "backend-workers": { environments: "dev", services: "AUTH=auth-api" },
    });
    const file = answered.files.find((f) => f.path === WRANGLER);
    expect(file?.status).toBe("merged");
    const merged = Bun.JSONC.parse(file?.write ?? "{}") as Record<
      string,
      unknown
    >;
    expectProjectKeys(merged);
    const env = merged.env as Record<string, Record<string, unknown>>;
    expect(env.dev?.services).toEqual([
      { binding: "AUTH", service: "auth-api-dev" },
    ]);
  });

  test("the same key changed on both sides is still a line conflict", async () => {
    await initOnDisk(ANSWERS);
    ctx = await projectCtx("disk");
    const config = await wrangler();
    handEdit(
      `${JSON.stringify({ ...config, workers_dev: "mine" }, null, INDENT)}\n`,
    );

    const answered = await plan({
      "backend-workers": { environments: "dev", workersDev: true },
    });
    expect(answered.files.find((f) => f.path === WRANGLER)?.status).toBe(
      "conflict",
    );
  });
});
