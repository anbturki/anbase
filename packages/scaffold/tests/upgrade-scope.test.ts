import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Answers, Module } from "../src/module";
import { renderProject } from "../src/render";
import { run } from "../src/runner";
import { applyUpgrade, planUpgrade } from "../src/upgrade";

const DB_FILE = "db.ts";
const TURBO_FILE = "turbo.json";
const COMPOSE_FILE = "compose.yaml";
const LAYOUT_FILE = "app/layout.tsx";
const GENERATOR = "create-app";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-upgrade-scope-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const quiet = createLogger({ quiet: true });

function roleOf(answers: Answers | undefined): string {
  return typeof answers?.role === "string" ? answers.role : "owner";
}

function turboFor(role: string): string {
  return `{ "env": ["DATABASE_URL_${role}"] }\n`;
}

function composeFor(role: string | null): string {
  if (role === null) return "services: {}\n";
  return `services: { db: ${role} }\n`;
}

/** The db module's answers drive files two other modules own. */
function dbModule(version = "0.1.0"): Module {
  return {
    id: "db",
    name: "db",
    description: "",
    category: "db",
    version,
    observes: ["compose"],
    async apply(ctx, answers) {
      await ctx.write(DB_FILE, `role: ${roleOf(answers)}\n`, {
        overwrite: true,
      });
    },
    async onSiblingApplied(ctx) {
      await ctx.read(COMPOSE_FILE);
      const role = roleOf(ctx.manifest.modules.db?.answers);
      await ctx.write(COMPOSE_FILE, composeFor(role), { overwrite: true });
    },
  };
}

async function writeTurbo(ctx: Parameters<Module["apply"]>[0]) {
  const next = turboFor(roleOf(ctx.manifest.modules.db?.answers));
  const current = (await ctx.exists(TURBO_FILE))
    ? await ctx.read(TURBO_FILE)
    : null;
  if (current !== next) {
    await ctx.write(TURBO_FILE, next, { overwrite: true });
  }
}

/** Like turborepo: its own apply already reads db's answers, so the hook may write nothing. */
function turboModule(version = "0.1.0"): Module {
  return {
    id: "turbo",
    name: "turbo",
    description: "",
    category: "devops",
    version,
    observes: ["db"],
    apply: writeTurbo,
    onSiblingApplied: writeTurbo,
  };
}

function composeModule(version = "0.1.0"): Module {
  return {
    id: "compose",
    name: "compose",
    description: "",
    category: "devops",
    version,
    async apply(ctx) {
      if (!(await ctx.exists(COMPOSE_FILE))) {
        await ctx.write(COMPOSE_FILE, composeFor(null));
      }
    },
  };
}

/** Rewrites a file an upstream generator creates, which a render never runs. */
const layoutModule: Module = {
  id: "client",
  name: "client",
  description: "",
  category: "frontend",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.exec("bunx", [GENERATOR]);
    if (!(await ctx.exists(LAYOUT_FILE))) return;
    const stock = await ctx.read(LAYOUT_FILE);
    await ctx.write(LAYOUT_FILE, `// wrapped\n${stock}`, { overwrite: true });
  },
};

async function init(
  modules: readonly Module[],
  answers: Record<string, Answers> = {},
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: quiet,
  });
  ctx.exec = async (_cmd, args) => {
    if (args.includes(GENERATOR)) {
      await Bun.write(join(dir, LAYOUT_FILE), "export default 1;\n");
    }
    return { stdout: "", stderr: "", exitCode: 0 };
  };
  await run(ctx, modules, { answers });
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

function local(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

const APPLY_ORDERS: [string, () => Module[]][] = [
  ["db first", () => [composeModule(), dbModule(), turboModule()]],
  ["turbo first", () => [turboModule(), composeModule(), dbModule()]],
];

describe("render commits", () => {
  test("each apply and sibling hook reports its modules, touches and commands", async () => {
    await init([composeModule(), dbModule()]);
    const render = await renderProject({
      manifest: await manifest(),
      modules: [composeModule(), dbModule(), layoutModule],
      projectDir: dir,
    });
    try {
      expect(
        render.commits.map((c) => [c.modules, c.touches.map((t) => t.path)]),
      ).toEqual([
        [["compose"], [COMPOSE_FILE]],
        [["db"], [DB_FILE]],
        [["db", "compose"], [COMPOSE_FILE]],
      ]);
    } finally {
      await render.dispose();
    }
  });
});

describe("a filtered upgrade covers the files wired to the named module", () => {
  test.each(APPLY_ORDERS)(
    "%s: an observer's file and a hook-written file come along",
    async (_order, modules) => {
      await init(modules());
      const result = await planUpgrade({
        cwd: dir,
        manifest: await manifest(),
        modules: modules(),
        merger: createGitMerger(),
        only: ["db"],
        answers: { db: { role: "app" } },
      });
      expect(result.files.map((f) => [f.path, f.status])).toEqual([
        [COMPOSE_FILE, "fast-forward"],
        [DB_FILE, "fast-forward"],
        [TURBO_FILE, "fast-forward"],
      ]);
    },
  );

  test.each(APPLY_ORDERS)(
    "%s: --apply writes every wired file in one pass",
    async (_order, modules) => {
      await init(modules());
      const m = await manifest();
      const plan = await planUpgrade({
        cwd: dir,
        manifest: m,
        modules: modules(),
        merger: createGitMerger(),
        only: ["db"],
        answers: { db: { role: "app" } },
      });
      await applyUpgrade({ cwd: dir, manifest: m, plan });
      expect(local(TURBO_FILE)).toBe(turboFor("app"));
      expect(local(COMPOSE_FILE)).toBe(composeFor("app"));
    },
  );

  test("wiring: false limits the plan to the named module's own files", async () => {
    await init([composeModule(), dbModule(), turboModule()]);
    const result = await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [composeModule(), dbModule(), turboModule()],
      merger: createGitMerger(),
      only: ["db"],
      wiring: false,
      answers: { db: { role: "app" } },
    });
    expect(result.files.map((f) => f.path)).toEqual([DB_FILE]);
  });
});

describe("module versions recorded by --apply", () => {
  const newer = () => [
    composeModule("0.2.0"),
    dbModule("0.2.0"),
    turboModule("0.2.0"),
  ];

  test("a full upgrade records every module at the rendered version", async () => {
    await init([composeModule(), dbModule(), turboModule()]);
    const m = await manifest();
    const plan = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: newer(),
      merger: createGitMerger(),
    });
    expect(plan.versions).toEqual({
      compose: "0.2.0",
      db: "0.2.0",
      turbo: "0.2.0",
    });
    await applyUpgrade({ cwd: dir, manifest: m, plan });
    const after = await manifest();
    expect(after.modules.db?.version).toBe("0.2.0");
    expect(after.modules.turbo?.version).toBe("0.2.0");
    expect(after.modules.compose?.version).toBe("0.2.0");
  });

  test("a filtered upgrade records the named module and its observers only", async () => {
    await init([composeModule(), dbModule(), turboModule()]);
    const m = await manifest();
    const plan = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: newer(),
      merger: createGitMerger(),
      only: ["db"],
    });
    await applyUpgrade({ cwd: dir, manifest: m, plan });
    const after = await manifest();
    expect(after.modules.db?.version).toBe("0.2.0");
    expect(after.modules.turbo?.version).toBe("0.2.0");
    expect(after.modules.compose?.version).toBe("0.1.0");
  });

  test("a dry run records nothing", async () => {
    await init([composeModule(), dbModule(), turboModule()]);
    await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: newer(),
      merger: createGitMerger(),
    });
    expect((await manifest()).modules.db?.version).toBe("0.1.0");
  });
});

describe("the patched-file report accounts for every patched entry", () => {
  test("a patched file the render cannot produce is listed as unrendered, with no base", async () => {
    await init([layoutModule]);
    expect((await manifest()).files[LAYOUT_FILE]?.kind).toBe("patched");
    const result = await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [layoutModule],
      merger: createGitMerger(),
    });
    expect(result.patched.map((f) => f.path)).not.toContain(LAYOUT_FILE);
    expect(result.unrendered).toEqual([
      { path: LAYOUT_FILE, module: "client", ancestor: false },
    ]);
  });

  test("a patched file compared without a stored base is marked, and gains one on apply", async () => {
    const pkgModule: Module = {
      id: "pkg",
      name: "pkg",
      description: "",
      category: "base",
      version: "0.1.0",
      async apply(ctx) {
        await ctx.patchPkg(
          ".",
          (pkg) => {
            pkg.name = "root";
          },
          { create: true },
        );
      },
    };
    await init([pkgModule]);
    const m = await manifest();
    const first = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [pkgModule],
      merger: createGitMerger(),
    });
    expect(first.patched.map((f) => [f.path, f.ancestor])).toEqual([
      ["package.json", false],
    ]);
    await applyUpgrade({ cwd: dir, manifest: m, plan: first });

    const second = await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [pkgModule],
      merger: createGitMerger(),
    });
    expect(second.patched.map((f) => [f.path, f.ancestor])).toEqual([
      ["package.json", true],
    ]);
    expect(second.unrendered).toEqual([]);
  });
});
