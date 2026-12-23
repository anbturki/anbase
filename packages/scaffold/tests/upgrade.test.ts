import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { BASE_DIR, readBase } from "../src/base";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { MANIFEST_PATH, type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Answers, Module } from "../src/module";
import { run } from "../src/runner";
import { InvalidScopeError } from "../src/scope";
import {
  applyUpgrade,
  blockedPatches,
  planUpgrade,
  UpgradeBlockedError,
  type UpgradeFile,
} from "../src/upgrade";

const DOCKERFILE = "apps/backend/Dockerfile.dev";
const DOCKERIGNORE = "apps/backend/.dockerignore";

const DOCKERFILE_V1 = [
  "FROM oven/bun:1",
  "WORKDIR /app",
  "COPY package.json .",
  "RUN bun install",
  "COPY . .",
  "EXPOSE 8080",
  'CMD ["bun", "run", "dev"]',
  "",
].join("\n");

const DOCKERIGNORE_V1 = "node_modules\n";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-upgrade-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function backendModule(dockerfile: string, dockerignore = DOCKERIGNORE_V1) {
  const mod: Module = {
    id: "backend",
    name: "Backend",
    description: "test backend",
    category: "backend",
    version: "0.1.0",
    async apply(ctx) {
      await ctx.patchPkg(
        ".",
        (pkg) => {
          pkg.name = "root";
        },
        { create: true },
      );
      await ctx.bunAdd(".", ["elysia"]);
      if (!(await ctx.exists(DOCKERFILE))) {
        await ctx.write(DOCKERFILE, dockerfile);
      }
      if (!(await ctx.exists(DOCKERIGNORE))) {
        await ctx.write(DOCKERIGNORE, dockerignore);
      }
    },
  };
  return mod;
}

const quiet = createLogger({ quiet: true });

async function init(mod: Module): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    cliVersion: "9.9.9",
    log: quiet,
  });
  // A disk ctx would really run `bun add`; stub exec so init stays offline.
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  await run(ctx, [mod]);
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

async function plan(mod: Module, adopt: readonly string[] = []) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [mod],
    merger: createGitMerger(),
    adopt,
  });
}

async function upgrade(mod: Module, adopt: readonly string[] = []) {
  const m = await manifest();
  const result = await planUpgrade({
    cwd: dir,
    manifest: m,
    modules: [mod],
    merger: createGitMerger(),
    adopt,
  });
  await applyUpgrade({ cwd: dir, manifest: m, plan: result });
  return result;
}

function fileOf(files: readonly UpgradeFile[], path: string): UpgradeFile {
  const found = files.find((f) => f.path === path);
  if (!found) throw new Error(`no plan entry for ${path}`);
  return found;
}

function local(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function edit(path: string, from: string, to: string): void {
  const content = local(path);
  if (!content.includes(from)) throw new Error(`${from} not in ${path}`);
  writeFileSync(join(dir, path), content.replace(from, to));
}

function snapshotTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else out[relative(root, full)] = readFileSync(full, "utf8");
    }
  };
  walk(root);
  return out;
}

describe("init records manifest v2 and the stored base", () => {
  test("owned files get a base equal to what was generated", async () => {
    await init(backendModule(DOCKERFILE_V1));
    const m = await manifest();
    expect(m.version).toBe(2);
    expect(m.cliVersion).toBe("9.9.9");
    expect(m.files[DOCKERFILE]).toEqual({ module: "backend", kind: "owned" });
    expect(m.files["package.json"]).toEqual({
      module: "backend",
      kind: "patched",
    });
    expect(await readBase(dir, DOCKERFILE)).toBe(DOCKERFILE_V1);
    expect(existsSync(join(dir, BASE_DIR, "package.json"))).toBe(false);
  });
});

describe("planUpgrade statuses", () => {
  test("a fresh init upgraded against the same template is all unchanged", async () => {
    await init(backendModule(DOCKERFILE_V1));
    const result = await plan(backendModule(DOCKERFILE_V1));
    expect(result.files.map((f) => [f.path, f.status])).toEqual([
      [DOCKERIGNORE, "unchanged"],
      [DOCKERFILE, "unchanged"],
    ]);
    expect(result.files.every((f) => f.write === undefined)).toBe(true);
    expect(
      result.patched.map((f) => [f.path, f.module, f.format, f.status]),
    ).toEqual([["package.json", "backend", "json", "unchanged"]]);
  });

  test("a template change over an untouched file fast-forwards", async () => {
    await init(backendModule(DOCKERFILE_V1));
    const v2 = DOCKERFILE_V1.replace("EXPOSE 8080", "EXPOSE 3000");
    const result = await upgrade(backendModule(v2));
    expect(fileOf(result.files, DOCKERFILE).status).toBe("fast-forward");
    expect(local(DOCKERFILE)).toBe(v2);
    expect(await readBase(dir, DOCKERFILE)).toBe(v2);
  });

  test("a local edit and a distant template change merge cleanly", async () => {
    await init(backendModule(DOCKERFILE_V1));
    edit(DOCKERFILE, "FROM oven/bun:1", "FROM oven/bun:1.3");
    const v2 = DOCKERFILE_V1.replace(
      'CMD ["bun", "run", "dev"]',
      'CMD ["bun", "dev"]',
    );
    const result = await upgrade(backendModule(v2));

    expect(fileOf(result.files, DOCKERFILE).status).toBe("merged");
    expect(local(DOCKERFILE)).toContain("FROM oven/bun:1.3");
    expect(local(DOCKERFILE)).toContain('CMD ["bun", "dev"]');
    expect(await readBase(dir, DOCKERFILE)).toBe(v2);
  });

  test("overlapping changes conflict inline and leave the base alone", async () => {
    await init(backendModule(DOCKERFILE_V1));
    edit(DOCKERFILE, "EXPOSE 8080", "EXPOSE 9000");
    const v2 = DOCKERFILE_V1.replace("EXPOSE 8080", "EXPOSE 3000");
    const result = await upgrade(backendModule(v2));

    const entry = fileOf(result.files, DOCKERFILE);
    expect(entry.status).toBe("conflict");
    expect(entry.conflicts).toBe(1);
    const merged = local(DOCKERFILE);
    expect(merged).toContain(
      "<<<<<<< local\nEXPOSE 9000\n=======\nEXPOSE 3000\n>>>>>>> anbase",
    );
    expect(await readBase(dir, DOCKERFILE)).toBe(DOCKERFILE_V1);
  });

  test("a file missing locally is new", async () => {
    await init(backendModule(DOCKERFILE_V1));
    rmSync(join(dir, DOCKERIGNORE));
    const result = await upgrade(backendModule(DOCKERFILE_V1));
    expect(fileOf(result.files, DOCKERIGNORE).status).toBe("new");
    expect(local(DOCKERIGNORE)).toBe(DOCKERIGNORE_V1);
  });

  test("a local edit with no template change stays unchanged", async () => {
    await init(backendModule(DOCKERFILE_V1));
    edit(DOCKERFILE, "EXPOSE 8080", "EXPOSE 9000");
    const result = await upgrade(backendModule(DOCKERFILE_V1));
    expect(fileOf(result.files, DOCKERFILE).status).toBe("unchanged");
    expect(local(DOCKERFILE)).toContain("EXPOSE 9000");
  });

  test("only limits the owned files; patched files are always planned", async () => {
    await init(backendModule(DOCKERFILE_V1));
    const result = await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [backendModule(DOCKERFILE_V1)],
      merger: createGitMerger(),
      only: ["someone-else"],
    });
    expect(result.files).toEqual([]);
    expect(result.patched.map((f) => f.path)).toEqual(["package.json"]);
  });
});

describe("projects scaffolded before manifest v2", () => {
  test("a v1 manifest reads as v2 with no files", async () => {
    await init(backendModule(DOCKERFILE_V1));
    await downgradeToV1();
    const m = await manifest();
    expect(m.version).toBe(2);
    expect(m.files).toEqual({});
    expect(m.modules.backend?.version).toBe("0.1.0");
  });

  test("a file equal to the render is adopted as the base", async () => {
    await init(backendModule(DOCKERFILE_V1));
    await downgradeToV1();
    const result = await upgrade(backendModule(DOCKERFILE_V1));
    expect(fileOf(result.files, DOCKERFILE).status).toBe("unchanged");
    expect(await readBase(dir, DOCKERFILE)).toBe(DOCKERFILE_V1);
    const m = await manifest();
    expect(m.files[DOCKERFILE]?.kind).toBe("owned");
    const onDisk: unknown = JSON.parse(local(MANIFEST_PATH));
    expect(onDisk).toMatchObject({ version: 2 });
  });

  test("a differing file is drift with a diff, and is left alone", async () => {
    await init(backendModule(DOCKERFILE_V1));
    await downgradeToV1();
    const v2 = DOCKERFILE_V1.replace("EXPOSE 8080", "EXPOSE 3000");
    const result = await upgrade(backendModule(v2));

    const entry = fileOf(result.files, DOCKERFILE);
    expect(entry.status).toBe("drift");
    expect(entry.diff).toContain("--- local/apps/backend/Dockerfile.dev");
    expect(entry.diff).toContain("-EXPOSE 8080\n+EXPOSE 3000");
    expect(local(DOCKERFILE)).toBe(DOCKERFILE_V1);
    expect(await readBase(dir, DOCKERFILE)).toBeNull();
  });

  test("--adopt takes the render for a drifted file", async () => {
    await init(backendModule(DOCKERFILE_V1));
    await downgradeToV1();
    const v2 = DOCKERFILE_V1.replace("EXPOSE 8080", "EXPOSE 3000");
    const result = await upgrade(backendModule(v2), [DOCKERFILE]);

    const entry = fileOf(result.files, DOCKERFILE);
    expect(entry.status).toBe("drift");
    expect(entry.adopted).toBe(true);
    expect(result.unmatchedAdopt).toEqual([]);
    expect(local(DOCKERFILE)).toBe(v2);
    expect(await readBase(dir, DOCKERFILE)).toBe(v2);
  });

  test("--adopt of a path that did not drift is reported back", async () => {
    await init(backendModule(DOCKERFILE_V1));
    const result = await plan(backendModule(DOCKERFILE_V1), ["nope.txt"]);
    expect(result.unmatchedAdopt).toEqual(["nope.txt"]);
  });
});

describe("dry run", () => {
  test("planning writes nothing to the project", async () => {
    await init(backendModule(DOCKERFILE_V1));
    edit(DOCKERFILE, "EXPOSE 8080", "EXPOSE 9000");
    rmSync(join(dir, DOCKERIGNORE));
    const before = snapshotTree(dir);

    const v2 = DOCKERFILE_V1.replace("EXPOSE 8080", "EXPOSE 3000");
    const result = await plan(backendModule(v2, "node_modules\ndist\n"));

    expect(result.files.map((f) => f.status).sort()).toEqual([
      "conflict",
      "new",
    ]);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("the render dir is removed afterwards", async () => {
    await init(backendModule(DOCKERFILE_V1));
    let rendered = "";
    await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [backendModule(DOCKERFILE_V1)],
      merger: createGitMerger(),
      format: async (renderDir) => {
        rendered = renderDir;
      },
    });
    expect(rendered).not.toBe("");
    expect(existsSync(rendered)).toBe(false);
  });
});

describe("installed dependencies in a render", () => {
  const TEMPLATE = "node_modules/tpl-pkg/templates/config.jsonc";
  const OUTPUT = "config.jsonc";

  const templated: Module = {
    id: "templated",
    name: "Templated",
    description: "writes a file from an installed package's template",
    category: "devops",
    version: "0.1.0",
    async apply(ctx) {
      await ctx.bunAdd(".", ["tpl-pkg"]);
      if (!(await ctx.exists(TEMPLATE))) {
        throw new Error("tpl-pkg is not installed");
      }
      if (!(await ctx.exists(OUTPUT))) {
        await ctx.write(OUTPUT, await ctx.read(TEMPLATE));
      }
    },
  };

  test("a module reading an installed package's template renders from the project's install", async () => {
    mkdirSync(join(dir, "node_modules/tpl-pkg/templates"), { recursive: true });
    writeFileSync(join(dir, TEMPLATE), '{ "name": "<NAME>" }\n');
    await init(templated);

    const result = await plan(templated);

    expect(fileOf(result.files, OUTPUT).status).toBe("unchanged");
    expect(result.files.map((f) => f.path)).not.toContain(TEMPLATE);
  });
});

async function downgradeToV1(): Promise<void> {
  const m = await manifest();
  const v1 = {
    version: 1,
    scope: m.scope,
    appName: m.appName,
    preset: m.preset,
    createdAt: m.createdAt,
    modules: m.modules,
  };
  writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(v1, null, 2));
  rmSync(join(dir, BASE_DIR), { recursive: true, force: true });
}

async function initAs(
  mods: readonly Module[],
  scope: string,
  answers: Record<string, Answers> = {},
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope,
    appName: "t",
    preset: "api",
    log: quiet,
  });
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  await run(ctx, mods, { answers });
}

describe("scope migration", () => {
  const CLIENT = "packages/db/src/client.ts";
  const client = (scope: string, tail = "") =>
    `import { shared } from "${scope}/shared";\nexport const db = shared;\n${tail}`;

  function dbModule(tail = ""): Module {
    return {
      id: "db",
      name: "db",
      description: "",
      category: "db",
      version: "0.1.0",
      async apply(ctx) {
        await ctx.patchPkg(
          ".",
          (pkg) => {
            pkg.name = `${ctx.scope}/root`;
          },
          { create: true },
        );
        if (!(await ctx.exists(CLIENT))) {
          await ctx.write(CLIENT, client(ctx.scope, tail));
        }
      },
    };
  }

  async function planScope(mod: Module, scope: string) {
    return await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [mod],
      merger: createGitMerger(),
      scope,
    });
  }

  async function upgradeScope(mod: Module, scope: string) {
    const m = await manifest();
    const result = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [mod],
      merger: createGitMerger(),
      scope,
    });
    await applyUpgrade({ cwd: dir, manifest: m, plan: result });
    return result;
  }

  test("with no base, a file differing only in scope fast-forwards", async () => {
    await initAs([dbModule()], "@initech");
    await downgradeToV1();
    const result = await upgradeScope(dbModule(), "@globex");

    expect(fileOf(result.files, CLIENT).status).toBe("fast-forward");
    expect(local(CLIENT)).toBe(client("@globex"));
    expect(await readBase(dir, CLIENT)).toBe(client("@globex"));
    expect((await manifest()).scope).toBe("@globex");
  });

  test("without --scope the same project reads as drift", async () => {
    await initAs([dbModule()], "@initech");
    await downgradeToV1();
    const m = await manifest();
    m.scope = "@globex";
    const result = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [dbModule()],
      merger: createGitMerger(),
    });
    expect(fileOf(result.files, CLIENT).status).toBe("drift");
  });

  test("a real difference beside the scope is still drift", async () => {
    await initAs([dbModule()], "@initech");
    await downgradeToV1();
    const result = await planScope(dbModule("// v2\n"), "@globex");
    const entry = fileOf(result.files, CLIENT);
    expect(entry.status).toBe("drift");
    expect(entry.diff).toContain('-import { shared } from "@initech/shared";');
  });

  test("a local edit keeps its content and takes the new scope", async () => {
    await initAs([dbModule()], "@initech");
    writeFileSync(join(dir, CLIENT), `${client("@initech")}// mine\n`);
    const result = await upgradeScope(dbModule(), "@globex");

    expect(fileOf(result.files, CLIENT).status).toBe("merged");
    expect(local(CLIENT)).toBe(`${client("@globex")}// mine\n`);
    expect(await readBase(dir, CLIENT)).toBe(client("@globex"));
  });

  test("a local edit and a template change three-way merge across the rename", async () => {
    await initAs([dbModule()], "@initech");
    writeFileSync(join(dir, CLIENT), `// mine\n${client("@initech")}`);
    const result = await upgradeScope(dbModule("// v2\n"), "@globex");

    expect(fileOf(result.files, CLIENT).status).toBe("merged");
    expect(local(CLIENT)).toBe(`// mine\n${client("@globex", "// v2\n")}`);
  });

  test("a conflict across the rename stores the base in the new scope", async () => {
    await initAs([dbModule()], "@initech");
    writeFileSync(
      join(dir, CLIENT),
      client("@initech").replace("= shared", "= mine"),
    );
    const v2 = dbModule();
    const conflicting: Module = {
      ...v2,
      async apply(ctx) {
        await v2.apply(ctx, {});
        await ctx.write(CLIENT, client(ctx.scope).replace("= shared", "= v2"), {
          overwrite: true,
        });
      },
    };
    const result = await upgradeScope(conflicting, "@globex");

    expect(fileOf(result.files, CLIENT).status).toBe("conflict");
    expect(await readBase(dir, CLIENT)).toBe(client("@globex"));
    expect(local(CLIENT)).toContain('"@globex/shared"');
  });

  test("a patched key naming the old scope is updated; one the render lacks is reported", async () => {
    await initAs([dbModule()], "@initech");
    const pkg = JSON.parse(local("package.json"));
    pkg.dependencies = { "@initech/shared": "workspace:*" };
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
    const result = await planScope(dbModule(), "@globex");
    const patched = result.patched.find((p) => p.path === "package.json");
    expect(patched?.changes).toEqual([
      {
        path: ["name"],
        op: "update",
        next: "@globex/root",
        local: "@initech/root",
      },
    ]);
    expect(result.staleScope).toEqual(["package.json"]);
    expect(local("package.json")).toContain("@initech/root");
  });

  test("an unchanged scope reports no stale files", async () => {
    await initAs([dbModule()], "@initech");
    const result = await planScope(dbModule(), "@initech");
    expect(result.staleScope).toEqual([]);
    expect(result.files.map((f) => f.status)).toEqual(["unchanged"]);
  });

  test("an invalid scope is refused before rendering", async () => {
    await initAs([dbModule()], "@initech");
    await expect(planScope(dbModule(), "globex")).rejects.toBeInstanceOf(
      InvalidScopeError,
    );
  });

  test("planning a scope change writes nothing", async () => {
    await initAs([dbModule()], "@initech");
    await downgradeToV1();
    const before = snapshotTree(dir);
    const result = await planScope(dbModule(), "@globex");
    expect(fileOf(result.files, CLIENT).status).toBe("fast-forward");
    expect(snapshotTree(dir)).toEqual(before);
  });
});

describe("answers passed to an upgrade", () => {
  const CONFIG = "apps/backend/src/lib/auth.ts";
  const DEFAULT_METHODS = ["password", "code"];

  const authModule: Module = {
    id: "auth",
    name: "auth",
    description: "",
    category: "auth",
    version: "0.1.0",
    async apply(ctx, answers) {
      const methods = Array.isArray(answers.methods)
        ? answers.methods
        : DEFAULT_METHODS;
      const label = typeof answers.label === "string" ? answers.label : "app";
      if (!(await ctx.exists(CONFIG))) {
        await ctx.write(CONFIG, `${label}: ${methods.join(",")}\n`);
      }
    },
  };

  async function upgradeAnswers(answers: Record<string, Answers>) {
    const m = await manifest();
    const result = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [authModule],
      merger: createGitMerger(),
      answers,
    });
    await applyUpgrade({ cwd: dir, manifest: m, plan: result });
    return result;
  }

  test("an unrecorded answer renders defaults, so a passwordless file drifts", async () => {
    await initAs([authModule], "@t", { auth: { methods: ["code"] } });
    await downgradeToV1();
    const m = await manifest();
    delete m.modules.auth?.answers;
    const result = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [authModule],
      merger: createGitMerger(),
    });
    expect(fileOf(result.files, CONFIG).status).toBe("drift");
  });

  test("passed answers drive the render and are recorded on apply", async () => {
    await initAs([authModule], "@t", { auth: { methods: ["code"] } });
    await downgradeToV1();
    const onDisk = await manifest();
    if (onDisk.modules.auth) delete onDisk.modules.auth.answers;
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(onDisk));

    const result = await upgradeAnswers({ auth: { methods: ["code"] } });

    expect(fileOf(result.files, CONFIG).status).toBe("unchanged");
    expect(local(CONFIG)).toBe("app: code\n");
    expect((await manifest()).modules.auth?.answers).toEqual({
      methods: ["code"],
    });
  });

  test("passed answers merge over recorded ones key by key", async () => {
    await initAs([authModule], "@t", {
      auth: { methods: ["code"], label: "x" },
    });
    const result = await upgradeAnswers({ auth: { label: "y" } });

    expect(result.answers).toEqual({ auth: { methods: ["code"], label: "y" } });
    expect((await manifest()).modules.auth?.answers).toEqual({
      methods: ["code"],
      label: "y",
    });
  });

  test("a dry run with answers records nothing", async () => {
    await initAs([authModule], "@t");
    const before = snapshotTree(dir);
    await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [authModule],
      merger: createGitMerger(),
      answers: { auth: { methods: ["code"] } },
    });
    expect(snapshotTree(dir)).toEqual(before);
  });
});

describe("patched files and installs the render adds", () => {
  const LINKS = "apps/backend/src/links.ts";
  const SHARED_PKG = "packages/shared/package.json";
  const CONFIG = "apps/web/config.ts";
  const CONFIG_STOCK = "export default {};\n";
  const config = (proxy: boolean) => `export default { proxy: ${proxy} };\n`;

  // Publishing writes an owned file importing a subpath that only exists once
  // the shared package's exports gain it, and needs the backend to depend on
  // the shared package: the shape of a consumer's `sent-links` break.
  const linksModule: Module = {
    id: "links",
    name: "links",
    description: "",
    category: "backend",
    version: "0.1.0",
    async apply(ctx, answers) {
      const publish = answers.publish === true;
      await ctx.patchPkg(
        "packages/shared",
        (pkg) => {
          pkg.name ??= `${ctx.scope}/shared`;
          pkg.exports = { ".": "./index.ts" };
          if (publish) {
            pkg.exports = { ".": "./index.ts", "./links": "./links/index.ts" };
          }
        },
        { create: true },
      );
      const current = (await ctx.exists(CONFIG))
        ? await ctx.read(CONFIG)
        : CONFIG_STOCK;
      if (current === CONFIG_STOCK) {
        await ctx.write(CONFIG, config(publish), { overwrite: true });
      }
      if (!publish) return;
      await ctx.bunAdd("apps/backend", [`${ctx.scope}/shared@workspace:*`]);
      if (!(await ctx.exists(LINKS))) {
        await ctx.write(LINKS, `import "${ctx.scope}/shared/links";\n`);
      }
    },
  };

  type Call = { cmd: string; args: readonly string[]; cwd?: string };

  async function initLinks(): Promise<void> {
    mkdirSync(join(dir, "apps/backend"), { recursive: true });
    writeFileSync(join(dir, "apps/backend/package.json"), "{}\n");
    mkdirSync(join(dir, "apps/web"), { recursive: true });
    writeFileSync(join(dir, CONFIG), CONFIG_STOCK);
    const ctx = await createCtx({
      cwd: dir,
      scope: "@t",
      appName: "t",
      preset: "api",
      log: quiet,
    });
    ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
    await run(ctx, [linksModule]);
  }

  async function planLinks(opts: { keep?: string[] } = {}) {
    return await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [linksModule],
      merger: createGitMerger(),
      answers: { links: { publish: true } },
      keep: opts.keep,
    });
  }

  async function applyLinks(opts: { keep?: string[] } = {}) {
    const m = await manifest();
    const result = await planLinks(opts);
    const calls: Call[] = [];
    await applyUpgrade({
      cwd: dir,
      manifest: m,
      plan: result,
      exec: async (cmd, args, execOpts) => {
        calls.push({ cmd, args, cwd: execOpts?.cwd });
        return { stdout: "", stderr: "", exitCode: 0 };
      },
    });
    return { result, calls };
  }

  test("the exports entry, the code change and the install land with the owned file", async () => {
    await initLinks();
    const { result, calls } = await applyLinks();

    expect(fileOf(result.files, LINKS).status).toBe("new");
    expect(JSON.parse(local(SHARED_PKG)).exports).toEqual({
      ".": "./index.ts",
      "./links": "./links/index.ts",
    });
    expect(local(CONFIG)).toBe(config(true));
    expect(calls).toEqual([
      {
        cmd: "bun",
        args: ["add", "@t/shared@workspace:*"],
        cwd: join(dir, "apps/backend"),
      },
    ]);
    expect(await readBase(dir, SHARED_PKG)).toBe(
      result.patched.find((p) => p.path === SHARED_PKG)?.base ?? "",
    );
  });

  test("the dry run lists the key change, the diff and the install", async () => {
    await initLinks();
    const before = snapshotTree(dir);
    const result = await planLinks();
    const shared = result.patched.find((p) => p.path === SHARED_PKG);
    expect(shared?.status).toBe("patch");
    expect(shared?.changes).toEqual([
      { path: ["exports", "./links"], op: "add", next: "./links/index.ts" },
    ]);
    const code = result.patched.find((p) => p.path === CONFIG);
    expect(code?.diff).toContain("+export default { proxy: true };");
    expect(result.installs).toEqual([
      {
        workspace: "apps/backend",
        dev: false,
        specs: ["@t/shared@workspace:*"],
      },
    ]);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("an edited code file blocks the apply and nothing is written", async () => {
    await initLinks();
    writeFileSync(join(dir, CONFIG), `// mine\n${config(false)}`);
    const before = snapshotTree(dir);
    const m = await manifest();
    const result = await planLinks();
    expect(result.patched.find((p) => p.path === CONFIG)?.status).toBe(
      "conflict",
    );
    await expect(
      applyUpgrade({ cwd: dir, manifest: m, plan: result }),
    ).rejects.toBeInstanceOf(UpgradeBlockedError);
    expect(snapshotTree(dir)).toEqual(before);
  });

  // The render of an older module version cannot be replayed, so the
  // recorded-answers render only proves a value was not edited.
  async function recordOlderVersion(): Promise<void> {
    const m = await manifest();
    const entry = m.modules.links;
    if (entry) entry.version = "0.0.1";
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
  }

  test("a conflicting key blocks the apply", async () => {
    await initLinks();
    await recordOlderVersion();
    const pkg = JSON.parse(local(SHARED_PKG));
    pkg.exports["."] = "./src/index.ts";
    writeFileSync(join(dir, SHARED_PKG), JSON.stringify(pkg));
    const result = await planLinks();
    const shared = result.patched.find((p) => p.path === SHARED_PKG);
    expect(shared?.status).toBe("conflict");
    expect(blockedPatches(result).map((p) => p.path)).toEqual([SHARED_PKG]);
  });

  test("--keep applies the safe keys, keeps the local value and settles the next upgrade", async () => {
    await initLinks();
    await applyLinks();
    writeFileSync(
      join(dir, BASE_DIR, SHARED_PKG),
      JSON.stringify({ name: "@t/shared", exports: { ".": "./old.ts" } }),
    );
    const pkg = JSON.parse(local(SHARED_PKG));
    pkg.exports["."] = "./src/index.ts";
    writeFileSync(join(dir, SHARED_PKG), JSON.stringify(pkg));

    await applyLinks({ keep: [SHARED_PKG] });
    expect(JSON.parse(local(SHARED_PKG)).exports).toEqual({
      ".": "./src/index.ts",
      "./links": "./links/index.ts",
    });

    const again = await planLinks();
    expect(again.patched.find((p) => p.path === SHARED_PKG)?.status).toBe(
      "unchanged",
    );
    expect(blockedPatches(again)).toEqual([]);
  });

  test("a patched file deleted since the last apply stays deleted while the template holds still", async () => {
    await initLinks();
    await applyLinks();
    rmSync(join(dir, SHARED_PKG));
    const shared = (await planLinks()).patched.find(
      (p) => p.path === SHARED_PKG,
    );
    expect(shared?.status).toBe("unchanged");
    expect(shared?.write).toBeUndefined();
  });

  test("a deleted patched file whose template moved is a conflict, and --keep keeps it deleted", async () => {
    await initLinks();
    await applyLinks();
    writeFileSync(join(dir, BASE_DIR, SHARED_PKG), '{ "name": "@t/shared" }\n');
    rmSync(join(dir, SHARED_PKG));

    const result = await planLinks();
    const shared = result.patched.find((p) => p.path === SHARED_PKG);
    expect(shared?.status).toBe("conflict");
    expect(shared?.write).toBeUndefined();
    expect(blockedPatches(result).map((p) => p.path)).toEqual([SHARED_PKG]);

    await applyLinks({ keep: [SHARED_PKG] });
    expect(existsSync(join(dir, SHARED_PKG))).toBe(false);
    const again = (await planLinks()).patched.find(
      (p) => p.path === SHARED_PKG,
    );
    expect(again?.status).toBe("unchanged");
  });

  test("a patched file missing with no stored base is still created", async () => {
    await initLinks();
    await recordOlderVersion();
    rmSync(join(dir, SHARED_PKG));
    const shared = (await planLinks()).patched.find(
      (p) => p.path === SHARED_PKG,
    );
    expect(shared?.status).toBe("patch");
    expect(shared?.write).toBeDefined();
  });

  test("--keep naming no conflicting file is reported", async () => {
    await initLinks();
    const result = await planLinks({ keep: ["nope.json"] });
    expect(result.unmatchedResolutions.map((t) => t.raw)).toEqual([
      "nope.json",
    ]);
  });

  test("an install already declared locally is not pending", async () => {
    await initLinks();
    writeFileSync(
      join(dir, "apps/backend/package.json"),
      JSON.stringify({ dependencies: { "@t/shared": "workspace:*" } }),
    );
    expect((await planLinks()).installs).toEqual([]);
  });
});
