import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createGitMerger,
  createLogger,
  createProjectView,
  type FileDefaults,
  type FileOptionsByPath,
  fileOptionsFor,
  type Logger,
  type Module,
  newManifest,
  planUpgrade,
  readManifest,
  readsAsGenerated,
  run,
  selectKeyEditor,
} from "../src";

const WRANGLER = "wrangler.jsonc";
const ENV_EXAMPLE = ".env.example";
const COMPOSE = "compose.yaml";
const PKG = "package.json";

const CONFIG = {
  $schema: "node_modules/wrangler/config-schema.json",
  name: "api",
  env: { dev: { vars: { A: "1" } } },
};

const workerModule: Module = {
  id: "worker",
  name: "worker",
  description: "",
  category: "devops",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write(
      WRANGLER,
      `// the worker\n${JSON.stringify(CONFIG, null, 2)}\n`,
    );
    await ctx.addEnv({ API_URL: { value: "x", description: "The API" } });
    await ctx.addComposeService("api", {
      image: "api",
      environment: { A: "1" },
    });
    await ctx.addScripts(".", { dev: "bun run dev" });
  },
};

let dir: string;
let warnings: string[];
let log: Logger;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-file-layout-"));
  writeFileSync(join(dir, PKG), '{\n  "name": "demo"\n}\n');
  warnings = [];
  const quiet = createLogger({ quiet: true });
  log = { ...quiet, warn: (message: string) => warnings.push(message) };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const local = (path: string) => readFileSync(join(dir, path), "utf8");

async function apply(
  files?: FileOptionsByPath,
  modules = [workerModule],
  fileDefaults?: FileDefaults,
) {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "empty",
    log,
    files,
    fileDefaults,
    exec: async (_cmd, _args, opts) => {
      const pkg = join(opts?.cwd ?? dir, PKG);
      writeFileSync(pkg, local(PKG).replaceAll("\r\n", "\n"));
      return { stdout: "", stderr: "", exitCode: 0 };
    },
  });
  await run(ctx, modules);
  return ctx;
}

const LAYOUT: FileOptionsByPath = {
  [WRANGLER]: { layout: { indent: "\t" } },
  [ENV_EXAMPLE]: { layout: { eol: "\r\n" } },
  [COMPOSE]: { layout: { indent: "    " } },
  [PKG]: { layout: { indent: "\t" } },
};

describe("a module's writes follow the project's file layout", () => {
  test("without file options every write is byte for byte what the module wrote", async () => {
    await apply();
    expect(local(WRANGLER)).toBe(
      `// the worker\n${JSON.stringify(CONFIG, null, 2)}\n`,
    );
    expect(local(ENV_EXAMPLE)).toBe("# The API\nAPI_URL=x\n\n");
    expect(local(COMPOSE)).toBe(
      'services:\n  api:\n    image: api\n    environment:\n      A: "1"\n',
    );
    expect(local(PKG)).toBe(
      '{\n  "name": "demo",\n  "scripts": {\n    "dev": "bun run dev"\n  }\n}\n',
    );
  });

  test("ctx.write, env, compose and package.json helpers write in the configured layout", async () => {
    await apply(LAYOUT);
    expect(local(WRANGLER)).toBe(
      `// the worker\n${JSON.stringify(CONFIG, null, "\t")}\n`,
    );
    expect(local(ENV_EXAMPLE)).toBe("# The API\r\nAPI_URL=x\r\n\r\n");
    expect(local(COMPOSE)).toBe(
      'services:\n    api:\n        image: api\n        environment:\n            A: "1"\n',
    );
    expect(local(PKG)).toBe(
      '{\n\t"name": "demo",\n\t"scripts": {\n\t\t"dev": "bun run dev"\n\t}\n}\n',
    );
  });

  test("a later key edit to a laid-out file keeps its layout", async () => {
    const ctx = await apply(LAYOUT);
    const editor = selectKeyEditor("jsonc");
    const edited = editor.apply(local(WRANGLER), [
      { kind: "set", path: ["main"], value: "src/worker.ts" },
    ]);
    await ctx.write(WRANGLER, edited, { overwrite: true });
    expect(local(WRANGLER)).toContain('\n\t"main": "src/worker.ts"\n');
    expect(local(WRANGLER)).not.toContain("\n  ");
  });

  test("a revert's edits keep the layout too", async () => {
    const ctx = await apply(LAYOUT);
    await ctx.removeEnv(["API_URL"]);
    await ctx.removeComposeService("api");
    expect(local(ENV_EXAMPLE)).toBe("# The API\r\n# API_URL=x\r\n\r\n");
    expect(local(COMPOSE)).toBe("services: {}\n");
  });

  test("ctx.fileOptions reads an entry by its normalized path, and nothing else", async () => {
    const ctx = await apply(LAYOUT);
    expect(ctx.fileOptions(`./${WRANGLER}`)).toEqual({
      layout: { indent: "\t" },
    });
    expect(ctx.fileOptions("other.json")).toEqual({});
    expect(ctx.fileOptions("constructor")).toEqual({});
  });

  test("content that is not the file's format is written as it is, with a warning", async () => {
    const broken: Module = {
      ...workerModule,
      id: "broken",
      async apply(ctx) {
        await ctx.write("data.json", "{ not json\n");
      },
    };
    await apply({ "data.json": { layout: { indent: "\t" } } }, [broken]);
    expect(local("data.json")).toBe("{ not json\n");
    expect(warnings).toEqual([
      "data.json does not parse as json, so its configured layout was not applied.",
    ]);
  });

  test("a file read as text keeps what the module wrote", async () => {
    await apply({ [WRANGLER]: { format: "text", layout: { indent: "\t" } } });
    expect(local(WRANGLER)).toBe(
      `// the worker\n${JSON.stringify(CONFIG, null, 2)}\n`,
    );
  });
});

describe("the first write and the upgrade render apply the same layout", () => {
  async function plannedStatus(patchFiles?: FileOptionsByPath) {
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: [workerModule],
      merger: createGitMerger(),
      patchFiles,
    });
    const owned = plan.files.find((f) => f.path === WRANGLER);
    const patched = plan.patched.filter((f) => f.status !== "unchanged");
    return { owned: owned?.status, patched: patched.map((f) => f.path) };
  }

  test("a project that configured a layout sees nothing to upgrade", async () => {
    await apply(LAYOUT);
    expect(await plannedStatus(LAYOUT)).toEqual({
      owned: "unchanged",
      patched: [],
    });
  });

  test("without the layout in the render, the laid-out owned file would read as changed", async () => {
    await apply(LAYOUT);
    expect((await plannedStatus()).owned).toBe("fast-forward");
  });

  test("an upgrade's key merge into package.json keeps the configured layout", async () => {
    await apply(LAYOUT);
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    const withTest: Module = {
      ...workerModule,
      version: "0.2.0",
      async apply(ctx) {
        await workerModule.apply(ctx, {});
        await ctx.addScripts(".", { test: "bun test" });
      },
    };
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: [withTest],
      merger: createGitMerger(),
      patchFiles: LAYOUT,
    });
    const pkg = plan.patched.find((f) => f.path === PKG);
    expect(pkg?.write).toBe(
      '{\n\t"name": "demo",\n\t"scripts": {\n\t\t"dev": "bun run dev",\n\t\t"test": "bun test"\n\t}\n}\n',
    );
  });
});

describe("project-wide layout and newKeys", () => {
  test("every key-format file takes the project layout; a file's own entry wins field by field", async () => {
    await apply({ [ENV_EXAMPLE]: { layout: { eol: "\n" } } }, [workerModule], {
      layout: { indent: "\t", eol: "\r\n" },
    });
    expect(local(WRANGLER)).toBe(
      `// the worker\r\n${JSON.stringify(CONFIG, null, "\t").replaceAll("\n", "\r\n")}\r\n`,
    );
    expect(local(ENV_EXAMPLE)).toBe("# The API\nAPI_URL=x\n\n");
  });

  test("a project-wide tab indent leaves YAML files, which take spaces only, at their own indent", async () => {
    await apply(undefined, [workerModule], { layout: { indent: "\t" } });
    expect(local(COMPOSE)).toBe(
      'services:\n  api:\n    image: api\n    environment:\n      A: "1"\n',
    );
    expect(warnings).toEqual([]);
  });

  test("fileOptionsFor merges defaults under the file's own entry", () => {
    const files = {
      "a.json": { layout: { eol: "\n" as const }, newKeys: "end" as const },
    };
    const defaults: FileDefaults = {
      layout: { indent: "\t", eol: "\r\n" },
      newKeys: "render",
    };
    expect(fileOptionsFor(files, "a.json", defaults)).toEqual({
      layout: { indent: "\t", eol: "\n" },
      newKeys: "end",
    });
    expect(fileOptionsFor(files, "b.json", defaults)).toEqual({
      layout: { indent: "\t", eol: "\r\n" },
      newKeys: "render",
    });
    expect(fileOptionsFor(files, "b.json")).toEqual({});
  });
});

describe("package.json after bun add and bun remove", () => {
  test("bun's LF rewrite is laid out again", async () => {
    const ctx = await apply({ [PKG]: { layout: { eol: "\r\n" } } });
    await ctx.bunAdd(".", ["left-pad"]);
    expect(local(PKG)).toContain('"name": "demo",\r\n');
    expect(local(PKG)).not.toMatch(/[^\r]\n/);
  });
});

describe("a layout the format cannot take", () => {
  test("a tab for a YAML file is written as the module produced it, with the reason", async () => {
    await apply({ [COMPOSE]: { layout: { indent: "\t" } } });
    expect(local(COMPOSE)).toContain("\n  api:\n");
    expect(warnings).toContain(
      "compose.yaml: its configured layout could not be applied to a yaml file (edit-failed; YAML takes a space indent only), so it was written as the module produced it.",
    );
  });
});

describe("readsAsGenerated", () => {
  const RENDER = '{\n  "name": "api",\n  "vars": { "A": "1" }\n}\n';
  const TABS = '{\n\t"name": "api",\n\t"vars": { "A": "1" }\n}\n';
  const CRLF_TABS = TABS.replaceAll("\n", "\r\n");

  async function viewWith(files: FileOptionsByPath) {
    const cwd = mkdtempSync(join(tmpdir(), "anbase-reads-as-generated-"));
    const view = await createProjectView({
      cwd,
      manifest: newManifest({
        scope: "@demo",
        appName: "demo",
        preset: "empty",
      }),
      files,
    });
    rmSync(cwd, { recursive: true, force: true });
    return view;
  }

  test("a raw file, written before a layout was set, still reads as generated", async () => {
    const view = await viewWith({ [WRANGLER]: { layout: { indent: "\t" } } });
    expect(readsAsGenerated(view, WRANGLER, RENDER, [RENDER])).toBe(true);
    expect(readsAsGenerated(view, WRANGLER, TABS, [RENDER])).toBe(true);
  });

  test("a file in an earlier layout reads as generated under a new one", async () => {
    const view = await viewWith({
      [WRANGLER]: { layout: { indent: "\t", eol: "\r\n" } },
    });
    expect(readsAsGenerated(view, WRANGLER, CRLF_TABS, [RENDER])).toBe(true);
    const later = await viewWith({
      [WRANGLER]: { layout: { indent: "    ", eol: "\n" } },
    });
    expect(readsAsGenerated(later, WRANGLER, CRLF_TABS, [RENDER])).toBe(true);
  });

  test("an edited value does not, in any layout", async () => {
    const view = await viewWith({ [WRANGLER]: { layout: { indent: "\t" } } });
    const edited = TABS.replace('"1"', '"2"');
    expect(readsAsGenerated(view, WRANGLER, edited, [RENDER])).toBe(false);
    expect(readsAsGenerated(view, WRANGLER, "not json", [RENDER])).toBe(false);
  });

  test("the view never writes: it has no write or exec", async () => {
    const view = await viewWith({});
    expect("write" in view).toBe(false);
    expect("exec" in view).toBe(false);
    expect("saveManifest" in view).toBe(false);
  });
});
