import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  createLogger,
  revert,
  run,
} from "@anbase/scaffold";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  STORAGE_CLIENT_0_3,
  WORKER_STORAGE_CLIENT_0_3,
} from "../src/modules/storage/legacy-sources";
import {
  STORAGE_CLIENT,
  storageClient,
  WORKER_STORAGE_CLIENT,
  workerStorageClient,
} from "../src/modules/storage/sources";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

const STORAGE = "apps/backend/src/lib/storage.ts";
const ON = { directUploads: true } as const;

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-storage-uploads-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

describe("storage.directUploads", () => {
  test("off by default: the client is exactly what storage generated before", async () => {
    await run(ctx, modulesByIds([...API, "storage"]), {});
    expect(await ctx.read(STORAGE)).toBe(STORAGE_CLIENT);
    expect(storageClient({ directUploads: false })).toBe(STORAGE_CLIENT);
    expect(workerStorageClient({ directUploads: false })).toBe(
      WORKER_STORAGE_CLIENT,
    );
    expect(STORAGE_CLIENT).toBe(STORAGE_CLIENT_0_3);
    expect(WORKER_STORAGE_CLIENT).toBe(WORKER_STORAGE_CLIENT_0_3);
  });

  test("on: the Bun client exports uploads() over s3SignedUploads with the S3 settings", async () => {
    await run(ctx, modulesByIds([...API, "storage"]), {
      answers: { storage: { directUploads: true } },
    });
    const client = await ctx.read(STORAGE);
    expect(client).toBe(storageClient(ON));
    expect(client).toContain(
      'import {\n  createLazyStore,\n  type DirectUploadStore,\n  s3CompatibleStore,\n  s3SignedUploads,\n  type WritableObjectStore,\n} from "@anbase/storage";',
    );
    expect(client).toContain(
      "function s3Uploads(): DirectUploadStore {\n  const env = s3Env();\n  return s3SignedUploads({\n    bucket: env.S3_BUCKET,",
    );
    expect(client).toContain("export function uploads(): DirectUploadStore {");
  });

  test("on with backend-workers: the R2 binding presigns its GETs through uploads()", async () => {
    await run(ctx, modulesByIds([...API, "storage", "backend-workers"]), {
      answers: { storage: { directUploads: true, r2Buckets: "files" } },
    });
    const client = await ctx.read(STORAGE);
    expect(client).toBe(workerStorageClient(ON));
    expect(client).toContain(
      "return scoped.runWithStore(r2BindingStore(bucket, { signer: bucketSigner }), fn);",
    );
    expect(client).toContain(
      "return uploads().presignGet(key, expiresInSeconds);",
    );
  });

  test("removing backend-workers keeps uploads() in the Bun client", async () => {
    await run(ctx, modulesByIds([...API, "storage", "backend-workers"]), {
      answers: { storage: { directUploads: true, r2Buckets: "files" } },
    });
    const workers = resolveModule("backend-workers");
    if (!workers) throw new Error("no backend-workers module");
    await revert(ctx, workers, { resolveModule });
    expect(await ctx.read(STORAGE)).toBe(storageClient(ON));
  });

  test("a re-apply switches an unedited client either way, and leaves an edited one", async () => {
    const storage = modulesByIds([...API, "storage"]);
    await run(ctx, storage, {});
    await run(ctx, storage, { answers: { storage: { directUploads: true } } });
    expect(await ctx.read(STORAGE)).toBe(storageClient(ON));
    await run(ctx, storage, { answers: { storage: { directUploads: false } } });
    expect(await ctx.read(STORAGE)).toBe(STORAGE_CLIENT);

    const edited = `${STORAGE_CLIENT}\nexport const mine = 1;\n`;
    writeFileSync(join(dir, STORAGE), edited);
    await run(ctx, storage, { answers: { storage: { directUploads: true } } });
    expect(await ctx.read(STORAGE)).toBe(edited);
  });

  test("a non-boolean answer is refused before anything is written", async () => {
    const applying = run(ctx, modulesByIds([...API, "storage"]), {
      answers: { storage: { directUploads: "yes" } },
    });
    expect(applying).rejects.toThrow(
      "storage: directUploads must be true or false, not yes.",
    );
  });

  test("biome leaves both clients with uploads as generated", async () => {
    await run(ctx, modulesByIds([...API, "storage"]), {});
    const files = {
      "apps/backend/src/lib/bun-client.ts": storageClient(ON),
      "apps/backend/src/lib/worker-client.ts": workerStorageClient(ON),
    };
    for (const [path, content] of Object.entries(files)) {
      writeFileSync(join(dir, path), content);
    }
    const biome = Bun.spawnSync(
      [
        require.resolve("@biomejs/biome/bin/biome"),
        "check",
        "--write",
        ...Object.keys(files),
      ],
      { cwd: dir },
    );
    expect(biome.stderr.toString()).not.toContain("error");
    for (const [path, content] of Object.entries(files)) {
      expect(await Bun.file(join(dir, path)).text()).toBe(content);
    }
  });
});
