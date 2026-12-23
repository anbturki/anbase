import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyUpgrade,
  createCtx,
  createGitMerger,
  createLogger,
  type Manifest,
  type Module,
  mergeRecordedAnswers,
  type PatchFileOptions,
  planUpgrade,
  readManifest,
  run,
  selectPatchAdapter,
} from "../src";

const TSCONFIG = "tsconfig.json";

function tsconfigModule(version: string, noEmit: boolean): Module {
  return {
    id: "ts",
    name: "ts",
    description: "",
    category: "base",
    version,
    async apply(ctx) {
      const compilerOptions = noEmit
        ? { strict: true, noEmit }
        : { strict: true };
      if (await ctx.exists(TSCONFIG)) await ctx.read(TSCONFIG);
      await ctx.write(
        TSCONFIG,
        `${JSON.stringify({ compilerOptions }, null, 2)}\n`,
        {
          overwrite: true,
        },
      );
    },
  };
}

const V1 = tsconfigModule("0.1.0", false);
const V2 = tsconfigModule("0.2.0", true);

let dir: string;
const quiet = createLogger({ quiet: true });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-patch-files-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const local = () => readFileSync(join(dir, TSCONFIG), "utf8");

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

/** A tsconfig.json the project had before, so v1's write makes it patched; then the project comments it. */
async function init(): Promise<void> {
  writeFileSync(join(dir, TSCONFIG), "{}\n");
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "empty",
    log: quiet,
  });
  await run(ctx, [V1]);
  writeFileSync(
    join(dir, TSCONFIG),
    local().replace(
      '"strict": true',
      '// strict everywhere\n    "strict": true',
    ),
  );
}

async function plan(patchFiles?: Record<string, PatchFileOptions>) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [V2],
    merger: createGitMerger(),
    patchFiles,
  });
}

describe("PlanUpgradeOptions.patchFiles", () => {
  test("by name, a commented tsconfig.json is strict json", async () => {
    await init();
    const [file] = (await plan()).patched;
    expect(file?.format).toBe("json");
    expect(file?.changes).toEqual([]);
  });

  test("format jsonc merges it key by key and keeps the comment", async () => {
    await init();
    const m = await manifest();
    const result = await plan({ [TSCONFIG]: { format: "jsonc" } });
    const [file] = result.patched;
    expect(file?.format).toBe("jsonc");
    expect(file?.status).toBe("patch");
    expect(file?.changes.map((c) => [c.op, c.path])).toEqual([
      ["add", ["compilerOptions", "noEmit"]],
    ]);
    await applyUpgrade({ cwd: dir, manifest: m, plan: result });
    expect(local()).toBe(
      '{\n  "compilerOptions": {\n    // strict everywhere\n    "strict": true,\n    "noEmit": true\n  }\n}\n',
    );
  });

  test("format text never edits keys", async () => {
    await init();
    const [file] = (await plan({ [TSCONFIG]: { format: "text" } })).patched;
    expect(file?.format).toBe("text");
    expect(file?.changes).toEqual([]);
  });

  test("layout sets the indent of what the upgrade writes", async () => {
    const sides = (next: string) => ({
      path: "wrangler.jsonc",
      local: "{}\n",
      base: null,
      next,
      toScope: (text: string) => text,
      merger: createGitMerger(),
      resolutions: { keys: new Map() },
    });
    const next = '{\n  "vars": { "A": "1" }\n}\n';
    const tabbed = await selectPatchAdapter("wrangler.jsonc", {
      layout: { indent: "\t" },
    }).plan(sides(next));
    const detected = await selectPatchAdapter("wrangler.jsonc").plan(
      sides(next),
    );
    expect(tabbed.write).toBe('{\n\t"vars": {\n\t\t"A": "1"\n\t}\n}\n');
    expect(detected.write).toBe('{\n  "vars": {\n    "A": "1"\n  }\n}\n');
  });
});

describe("mergeRecordedAnswers", () => {
  const at = "2026-09-01T00:00:00.000Z";
  const recorded: Manifest = {
    version: 2,
    scope: "@t",
    appName: "t",
    preset: "empty",
    createdAt: at,
    modules: {
      a: { version: "0.1.0", appliedAt: at, answers: { x: 1, y: 2 } },
      old: { version: "0.1.0", appliedAt: at },
    },
    files: {},
  };

  test("a passed key replaces only that key", () => {
    expect(mergeRecordedAnswers(recorded, { a: { y: 3 } })).toEqual({
      a: { x: 1, y: 3 },
    });
  });

  test("a module the manifest does not record is left out", () => {
    expect(mergeRecordedAnswers(recorded, { b: { y: 3 } })).toEqual({});
  });

  test("a module recorded without answers takes `unrecorded`, else only the passed ones", () => {
    expect(mergeRecordedAnswers(recorded, { old: { y: 3 } })).toEqual({
      old: { y: 3 },
    });
    expect(
      mergeRecordedAnswers(
        recorded,
        { old: { y: 3 } },
        { unrecorded: () => ({ x: 0, y: 0 }) },
      ),
    ).toEqual({ old: { x: 0, y: 3 } });
  });
});
