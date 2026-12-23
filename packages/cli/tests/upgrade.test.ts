import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  type Answers,
  BASE_DIR,
  createCtx,
  createGitMerger,
  createLogger,
  MANIFEST_PATH,
  type Manifest,
  type Module,
  planUpgrade,
  readBase,
  readManifest,
  run,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { PRESETS, type PresetId } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";

const FILE = "apps/backend/Dockerfile.dev";
const V1 =
  "FROM oven/bun:1\nWORKDIR /app\nCOPY . .\nRUN bun install\nEXPOSE 8080\n";
const noFormat = async () => {};

const CREATE_NEXT_APP_STUB: Record<string, string> = {
  "apps/client/package.json": '{ "name": "client" }\n',
  "apps/client/next.config.ts": "export default {};\n",
  "apps/client/src/app/globals.css": '@import "tailwindcss";\n',
  "apps/client/src/app/layout.tsx": [
    'import "./globals.css";',
    "",
    "export default function RootLayout({ children }: { children: React.ReactNode }) {",
    "  return (",
    '    <html lang="en">',
    "      <body>{children}</body>",
    "    </html>",
    "  );",
    "}",
    "",
  ].join("\n"),
};

let dir: string;
let installs: { cwd: string; args: readonly string[] }[];

type ConsoleSpy = ReturnType<typeof spyOn<Console, "log">>;
let logSpy: ConsoleSpy;
let errorSpy: ConsoleSpy;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-upgrade-"));
  installs = [];
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  logSpy.mockClear();
  errorSpy.mockClear();
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

function dockerModule(content: string): Module {
  return {
    id: "docker",
    name: "docker",
    description: "",
    category: "devops",
    version: "0.1.0",
    async apply(ctx) {
      if (!(await ctx.exists(FILE))) await ctx.write(FILE, content);
    },
  };
}

async function initWith(
  modules: readonly Module[],
  preset = "api",
  opts: { scope?: string; answers?: Record<string, Answers> } = {},
) {
  const ctx = await createCtx({
    cwd: dir,
    scope: opts.scope ?? "@demo",
    appName: "demo",
    preset,
    log: createLogger({ quiet: true }),
  });
  // Offline init: nothing a module runs executes. create-next-app is stood in
  // for by the files later modules patch, so they land on disk as `patched`.
  ctx.exec = async (cmd, args, execOpts) => {
    if (args.some((a) => a.startsWith("create-next-app"))) {
      for (const [path, content] of Object.entries(CREATE_NEXT_APP_STUB)) {
        await Bun.write(join(dir, path), content);
      }
    }
    return await fakeBunAdd(cmd, args, execOpts?.cwd ?? dir);
  };
  await run(ctx, modules, { answers: opts.answers });
}

const OK = { stdout: "", stderr: "", exitCode: 0 };

/** Records what `bun add` would declare, without installing anything. */
async function fakeBunAdd(
  cmd: string,
  args: readonly string[],
  cwd: string,
): Promise<typeof OK> {
  if (cmd !== "bun" || args[0] !== "add") return OK;
  const field = args.includes("-d") ? "devDependencies" : "dependencies";
  const path = join(cwd, "package.json");
  const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  pkg[field] ??= {};
  for (const spec of args.slice(1).filter((a) => !a.startsWith("-"))) {
    const at = spec.indexOf("@", 1);
    const name = at === -1 ? spec : spec.slice(0, at);
    pkg[field][name] = at === -1 ? "latest" : spec.slice(at + 1);
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
}

async function loadManifest(): Promise<Manifest> {
  const manifest = await readManifest(dir);
  if (!manifest) throw new Error("no manifest");
  return manifest;
}

/** What a project scaffolded before stored bases and recorded answers looks like. */
async function forgetBasesAndAnswers(): Promise<void> {
  const manifest = await loadManifest();
  for (const entry of Object.values(manifest.modules)) delete entry.answers;
  writeFileSync(
    join(dir, MANIFEST_PATH),
    JSON.stringify({ ...manifest, version: 1, files: undefined }),
  );
  rmSync(join(dir, BASE_DIR), { recursive: true, force: true });
}

function printed(spy: ConsoleSpy): string {
  return spy.mock.calls.map((call) => call.join(" ")).join("\n");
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

interface UpgradeFlags {
  apply?: boolean;
  adopt?: string[];
  keep?: string[];
  take?: string[];
  moduleIds?: string[];
  answers?: string[];
  scope?: string;
  assumeDefaults?: boolean;
}

function upgradeWith(
  modules: readonly AnswerableModule[],
  flags: UpgradeFlags = {},
) {
  return upgradeCommand({
    moduleIds: flags.moduleIds ?? [],
    apply: flags.apply ?? false,
    adopt: flags.adopt ?? [],
    keep: flags.keep ?? [],
    take: flags.take ?? [],
    answers: flags.answers ?? [],
    scope: flags.scope,
    assumeDefaults: flags.assumeDefaults ?? false,
    cwd: dir,
    modules,
    format: noFormat,
    formatWritten: noFormat,
    exec: async (cmd, args, execOpts) => {
      installs.push({ cwd: execOpts?.cwd ?? dir, args });
      return await fakeBunAdd(cmd, args, execOpts?.cwd ?? dir);
    },
  }).then(outcomeExit);
}

describe("upgrade over real built-in presets", () => {
  // Files the client module rewrites on top of create-next-app's output are
  // owned in a render (nothing was there) but patched on disk; the stricter
  // kind wins so upgrade never merges them.
  const cases: [PresetId, string[]][] = [
    ["api", ["package.json"]],
    ["full", ["apps/client/next.config.ts", "apps/client/src/app/globals.css"]],
  ];
  test.each(cases)(
    "a fresh %s init upgrades as all unchanged",
    async (preset, patched) => {
      await initWith(modulesByIds(PRESETS[preset].modules), preset);
      const manifest = await readManifest(dir);
      if (!manifest) throw new Error("no manifest");

      const plan = await planUpgrade({
        cwd: dir,
        manifest,
        modules: listBuiltInModules(),
        merger: createGitMerger(),
      });
      expect(plan.files.length).toBeGreaterThan(5);
      expect(plan.files.filter((f) => f.status !== "unchanged")).toEqual([]);
      expect(plan.dropped).toEqual([]);
      expect(plan.patched.map((p) => p.path)).toEqual(
        expect.arrayContaining(["package.json", ...patched]),
      );
      expect(await readBase(dir, "apps/backend/Dockerfile.dev")).toBe(
        readFileSync(join(dir, "apps/backend/Dockerfile.dev"), "utf8"),
      );
    },
  );
});

describe("upgradeCommand", () => {
  test("a dry run exits 0 and leaves the tree byte-identical", async () => {
    await initWith([dockerModule(V1)]);
    writeFileSync(join(dir, FILE), V1.replace("EXPOSE 8080", "EXPOSE 9000"));
    const before = snapshotTree(dir);

    const code = await upgradeWith([
      dockerModule(V1.replace("EXPOSE 8080", "EXPOSE 3000")),
    ]);

    expect(code).toBe(0);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("--apply with a conflict exits 1 and keeps the base", async () => {
    await initWith([dockerModule(V1)]);
    writeFileSync(join(dir, FILE), V1.replace("EXPOSE 8080", "EXPOSE 9000"));

    const code = await upgradeWith(
      [dockerModule(V1.replace("EXPOSE 8080", "EXPOSE 3000"))],
      { apply: true },
    );

    expect(code).toBe(1);
    expect(readFileSync(join(dir, FILE), "utf8")).toContain(">>>>>>> anbase");
    expect(await readBase(dir, FILE)).toBe(V1);
  });

  test("--apply of a fast-forward exits 0 and advances the base", async () => {
    await initWith([dockerModule(V1)]);
    const v2 = V1.replace("EXPOSE 8080", "EXPOSE 3000");
    expect(await upgradeWith([dockerModule(v2)], { apply: true })).toBe(0);
    expect(readFileSync(join(dir, FILE), "utf8")).toBe(v2);
    expect(await readBase(dir, FILE)).toBe(v2);
  });

  test("an unapplied module id is refused", async () => {
    await initWith([dockerModule(V1)]);
    expect(await upgradeWith([dockerModule(V1)], { moduleIds: ["nope"] })).toBe(
      1,
    );
  });

  test("--adopt naming no drifted file is refused before writing", async () => {
    await initWith([dockerModule(V1)]);
    const before = snapshotTree(dir);
    const code = await upgradeWith([dockerModule(V1)], {
      apply: true,
      adopt: ["missing.txt"],
    });
    expect(code).toBe(2);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("a project with no manifest is refused", async () => {
    expect(await upgradeWith([dockerModule(V1)])).toBe(1);
  });
});

describe("upgrade --answer", () => {
  const AUTH_FILE = "apps/backend/src/lib/auth.ts";
  const DEFAULT_METHODS = ["password", "code"];

  const authModule: AnswerableModule = {
    id: "auth",
    name: "auth",
    description: "",
    category: "auth",
    version: "0.1.0",
    answerSpecs: {
      methods: {
        kind: "choices",
        values: ["password", "code"],
        description: "Sign-in methods (default: all).",
      },
    },
    async apply(ctx, answers) {
      const methods = Array.isArray(answers.methods)
        ? answers.methods
        : DEFAULT_METHODS;
      if (!(await ctx.exists(AUTH_FILE))) {
        await ctx.write(AUTH_FILE, `methods: ${methods.join(",")}\n`);
      }
    },
  };

  async function passwordlessWithoutAnswers(): Promise<void> {
    await initWith([authModule], "api", {
      answers: { auth: { methods: ["code"] } },
    });
    await forgetBasesAndAnswers();
  }

  test("modules with no recorded answers are reported with their keys", async () => {
    await passwordlessWithoutAnswers();
    expect(await upgradeWith([authModule])).toBe(0);
    expect(printed(logSpy)).toContain(
      "rendering these modules with their defaults",
    );
    expect(printed(logSpy)).toContain("auth.methods");
  });

  test("passed answers are not reported as defaults", async () => {
    await passwordlessWithoutAnswers();
    await upgradeWith([authModule], { answers: ["auth.methods=code"] });
    expect(printed(logSpy)).not.toContain("auth.methods");
  });

  test("--adopt of a file owned by an unanswered module is refused", async () => {
    await passwordlessWithoutAnswers();
    const before = snapshotTree(dir);
    const code = await upgradeWith([authModule], {
      apply: true,
      adopt: [AUTH_FILE],
    });
    expect(code).toBe(2);
    expect(printed(errorSpy)).toContain("Refusing --adopt");
    expect(printed(errorSpy)).toContain(AUTH_FILE);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("--assume-defaults lets the default render be adopted", async () => {
    await passwordlessWithoutAnswers();
    const code = await upgradeWith([authModule], {
      apply: true,
      adopt: [AUTH_FILE],
      assumeDefaults: true,
    });
    expect(code).toBe(0);
    expect(readFileSync(join(dir, AUTH_FILE), "utf8")).toBe(
      "methods: password,code\n",
    );
  });

  test("with the real answers the file is unchanged and --apply records them", async () => {
    await passwordlessWithoutAnswers();
    const code = await upgradeWith([authModule], {
      apply: true,
      answers: ["auth.methods=code"],
    });
    expect(code).toBe(0);
    expect(readFileSync(join(dir, AUTH_FILE), "utf8")).toBe("methods: code\n");
    expect((await loadManifest()).modules.auth?.answers).toEqual({
      methods: ["code"],
    });
    expect(await readBase(dir, AUTH_FILE)).toBe("methods: code\n");
  });

  test("a dry run with --answer writes nothing", async () => {
    await passwordlessWithoutAnswers();
    const before = snapshotTree(dir);
    expect(
      await upgradeWith([authModule], { answers: ["auth.methods=code"] }),
    ).toBe(0);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("a malformed or unknown answer is refused", async () => {
    await passwordlessWithoutAnswers();
    expect(
      await upgradeWith([authModule], { answers: ["auth.methods=passkey"] }),
    ).toBe(1);
    expect(
      await upgradeWith([authModule, dockerModule(V1)], {
        answers: ["docker.x=1"],
      }),
    ).toBe(1);
  });

  test("a module not applied here cannot be answered", async () => {
    await initWith([dockerModule(V1)]);
    expect(
      await upgradeWith([authModule, dockerModule(V1)], {
        answers: ["auth.methods=code"],
      }),
    ).toBe(1);
  });

  test("real auth module: a passwordless project only drifts without its answers", async () => {
    const full = modulesByIds(PRESETS.full.modules);
    await initWith(full, "full", {
      answers: { auth: { methods: ["emailCode", "emailLink", "google"] } },
    });
    await forgetBasesAndAnswers();
    const manifest = await loadManifest();
    const plan = (answers?: Record<string, Answers>) =>
      planUpgrade({
        cwd: dir,
        manifest,
        modules: listBuiltInModules(),
        merger: createGitMerger(),
        answers,
      });

    const guessed = await plan();
    const authFile = guessed.files.find(
      (f) => f.path === "apps/backend/src/lib/auth.ts",
    );
    expect(authFile?.status).toBe("drift");
    expect(authFile?.diff).toContain("emailAndPassword");

    const answered = await plan({
      auth: { methods: ["emailCode", "emailLink", "google"] },
    });
    expect(
      answered.files.find((f) => f.path === "apps/backend/src/lib/auth.ts")
        ?.status,
    ).toBe("unchanged");
  });
});

describe("upgrade --scope", () => {
  const SCOPED = "packages/db/src/client.ts";
  const scoped = (scope: string) =>
    `import { shared } from "${scope}/shared";\nexport const db = shared;\n`;
  const dbModule: Module = {
    id: "db",
    name: "db",
    description: "",
    category: "db",
    version: "0.1.0",
    async apply(ctx) {
      if (!(await ctx.exists(SCOPED)))
        await ctx.write(SCOPED, scoped(ctx.scope));
    },
  };

  test("a renamed project fast-forwards and records the new scope", async () => {
    await initWith([dbModule], "api", { scope: "@initech" });
    await forgetBasesAndAnswers();
    const code = await upgradeWith([dbModule], {
      apply: true,
      scope: "@globex",
    });
    expect(code).toBe(0);
    expect(printed(logSpy)).toContain("fast-forward");
    expect(readFileSync(join(dir, SCOPED), "utf8")).toBe(scoped("@globex"));
    expect((await loadManifest()).scope).toBe("@globex");
  });

  test("a dry run with --scope writes nothing", async () => {
    await initWith([dbModule], "api", { scope: "@initech" });
    const before = snapshotTree(dir);
    expect(await upgradeWith([dbModule], { scope: "@globex" })).toBe(0);
    expect(snapshotTree(dir)).toEqual(before);
  });

  test.each(["globex", "@Globex", "@", "@a/b"])(
    "an invalid scope %p is refused",
    async (scope) => {
      await initWith([dbModule], "api", { scope: "@initech" });
      const before = snapshotTree(dir);
      expect(await upgradeWith([dbModule], { apply: true, scope })).toBe(2);
      expect(printed(errorSpy)).toContain("Invalid scope");
      expect(snapshotTree(dir)).toEqual(before);
    },
  );

  test.each(["api", "full"] as const)(
    "real %s preset: a scope migration leaves no owned file drifting",
    async (preset) => {
      await initWith(modulesByIds(PRESETS[preset].modules), preset, {
        scope: "@initech",
      });
      await forgetBasesAndAnswers();
      const manifest = await loadManifest();
      const plan = await planUpgrade({
        cwd: dir,
        manifest,
        modules: listBuiltInModules(),
        merger: createGitMerger(),
        scope: "@globex",
      });
      expect(plan.files.filter((f) => f.status === "drift")).toEqual([]);
      expect(
        plan.files.filter((f) => f.status === "fast-forward").length,
      ).toBeGreaterThan(0);
      // The render renames the root package; dependency keys only the
      // project's install wrote still name the old scope.
      expect(plan.staleScope).not.toContain("package.json");
      expect(plan.staleScope).toContain("apps/backend/package.json");
    },
  );
});

interface Workspace {
  dir: string;
  pkg: {
    name?: string;
    exports?: Record<string, unknown>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
}

function workspacesOf(root: string): Workspace[] {
  const found: Workspace[] = [];
  for (const group of ["apps", "packages"]) {
    const at = join(root, group);
    if (!existsSync(at)) continue;
    for (const name of readdirSync(at)) {
      const pkgPath = join(at, name, "package.json");
      if (!existsSync(pkgPath)) continue;
      found.push({
        dir: join(at, name),
        pkg: JSON.parse(readFileSync(pkgPath, "utf8")),
      });
    }
  }
  return found;
}

const SCOPED_IMPORT = /(?:from|import)\s+"(@demo\/[^"/]+)(\/[^"]+)?"/g;

/**
 * Every `@demo/*` import in a workspace's source must name a workspace
 * package the importer declares, through an `exports` entry that exists:
 * the two things a consumer's upgrade left out.
 */
function unresolvedImports(root: string): string[] {
  const workspaces = workspacesOf(root);
  const byName = new Map(workspaces.map((w) => [w.pkg.name, w] as const));
  const failures: string[] = [];
  for (const importer of workspaces) {
    const files = Object.keys(snapshotTree(importer.dir)).filter(
      (path) => /\.tsx?$/.test(path) && !path.includes("node_modules"),
    );
    for (const file of files) {
      const source = readFileSync(join(importer.dir, file), "utf8");
      for (const [, name = "", sub] of source.matchAll(SCOPED_IMPORT)) {
        const where = `${relative(root, join(importer.dir, file))}: ${name}${sub ?? ""}`;
        const target = byName.get(name);
        if (!target) {
          failures.push(`${where} (no such workspace)`);
          continue;
        }
        const declared =
          target === importer ||
          name in (importer.pkg.dependencies ?? {}) ||
          name in (importer.pkg.devDependencies ?? {});
        if (!declared) failures.push(`${where} (not a dependency)`);
        const entry = sub ? `.${sub}` : ".";
        const exported = !target.pkg.exports || entry in target.pkg.exports;
        if (!exported) failures.push(`${where} (no exports entry ${entry})`);
      }
    }
  }
  return failures;
}

describe("upgrade --apply brings patched changes with the owned files", () => {
  const CONSUMER_ANSWERS = [
    "base.portBlock=3900",
    "client.sameOriginApiProxy=true",
  ];

  /** A full project as an older CLI left it: bases stored, no answers recorded. */
  async function olderFullProject(): Promise<void> {
    await initWith(modulesByIds(PRESETS.full.modules), "full");
    const manifest = await loadManifest();
    for (const entry of Object.values(manifest.modules)) delete entry.answers;
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(manifest));
  }

  test("the fixture starts with every import resolving and no published links", async () => {
    await olderFullProject();
    expect(unresolvedImports(dir)).toEqual([]);
    expect(existsSync(join(dir, "packages/shared/sent-links"))).toBe(false);
  });

  test("a consumer's answers upgrade into a project whose imports all resolve", async () => {
    await olderFullProject();
    const code = await upgradeWith(listBuiltInModules(), {
      apply: true,
      answers: CONSUMER_ANSWERS,
    });

    expect(printed(errorSpy)).toBe("");
    expect(code).toBe(0);
    const clientConfig = readFileSync(
      join(dir, "apps/client/next.config.ts"),
      "utf8",
    );
    expect(clientConfig).toContain("rewrites()");
    expect(clientConfig).toContain("localhost:3901");
    expect(readFileSync(join(dir, ".env.example"), "utf8")).toContain(
      "WEB_APP_URL=",
    );
    expect(installs.map((i) => relative(dir, i.cwd))).toContain("apps/client");
    expect(unresolvedImports(dir)).toEqual([]);
  });

  test("publishing links through upgrade installs @anbase/sent-links where the generated code imports it", async () => {
    await olderFullProject();
    await upgradeWith(listBuiltInModules(), {
      apply: true,
      answers: CONSUMER_ANSWERS,
    });
    const added = (workspace: string) =>
      installs
        .filter((install) => relative(dir, install.cwd) === workspace)
        .flatMap((install) => install.args)
        .join(" ");
    expect(added("packages/shared")).toContain("@anbase/sent-links@^");
    expect(added("apps/client")).toContain("@anbase/sent-links@^");
    expect(added("apps/client")).toContain("@anbase/reverse-proxy@^");
  });

  test("the dry run prints the patches and the installs, and writes nothing", async () => {
    await olderFullProject();
    const before = snapshotTree(dir);
    expect(
      await upgradeWith(listBuiltInModules(), { answers: CONSUMER_ANSWERS }),
    ).toBe(0);
    const out = printed(logSpy);
    expect(out).toContain("packages/shared/package.json");
    expect(out).toContain('+ exports["./sent-links"]');
    expect(out).toContain("+  rewrites() {");
    expect(out).toContain("apps/client: bun add @demo/shared@workspace:*");
    expect(snapshotTree(dir)).toEqual(before);
  });

  test("a module-id filter says patched files, bumps and installs are still planned for every module", async () => {
    await olderFullProject();
    await upgradeWith(listBuiltInModules(), {
      moduleIds: ["backend"],
      answers: CONSUMER_ANSWERS,
    });
    expect(printed(logSpy)).toContain(
      "patched files, range bumps, installs and after-apply steps are planned for every module",
    );
    logSpy.mockClear();
    await upgradeWith(listBuiltInModules(), { answers: CONSUMER_ANSWERS });
    expect(printed(logSpy)).not.toContain("planned for every module");
  });

  test("an edited next.config.ts refuses the whole apply and prints the patch", async () => {
    await olderFullProject();
    const config = join(dir, "apps/client/next.config.ts");
    writeFileSync(config, `// mine\n${readFileSync(config, "utf8")}`);
    const before = snapshotTree(dir);

    const code = await upgradeWith(listBuiltInModules(), {
      apply: true,
      answers: CONSUMER_ANSWERS,
    });

    expect(code).toBe(1);
    expect(printed(errorSpy)).toContain("apps/client/next.config.ts");
    expect(printed(logSpy)).toContain("+  rewrites() {");
    expect(snapshotTree(dir)).toEqual(before);
    expect(installs).toEqual([]);
  });

  test("--keep lets that apply through and a second upgrade is settled", async () => {
    await olderFullProject();
    const configPath = "apps/client/next.config.ts";
    const config = join(dir, configPath);
    const edited = `// mine\n${readFileSync(config, "utf8").replace("reactCompiler: true,", "reactCompiler: true,\n  rewrites() {\n    return [];\n  },")}`;
    writeFileSync(config, edited);

    expect(
      await upgradeWith(listBuiltInModules(), {
        apply: true,
        answers: CONSUMER_ANSWERS,
        keep: [configPath],
      }),
    ).toBe(0);
    expect(readFileSync(config, "utf8")).toBe(edited);

    logSpy.mockClear();
    expect(await upgradeWith(listBuiltInModules(), { apply: true })).toBe(0);
    expect(printed(logSpy)).not.toContain("conflict ");
  });
});

describe("answers recorded at apply time", () => {
  test("a module applied with every default records an answers entry", async () => {
    await initWith(modulesByIds(["base", "biome"]), "empty", {
      answers: { base: {}, biome: {} },
    });
    const manifest = await loadManifest();
    expect(manifest.modules.base?.answers).toEqual({});
    expect(await upgradeWith(listBuiltInModules())).toBe(0);
    expect(printed(logSpy)).not.toContain(
      "rendering these modules with their defaults",
    );
  });

  test("a manifest from before #222 still reports its defaults", async () => {
    await initWith(modulesByIds(["base", "biome"]), "empty");
    await forgetBasesAndAnswers();
    expect(await upgradeWith(listBuiltInModules())).toBe(0);
    expect(printed(logSpy)).toContain(
      "rendering these modules with their defaults",
    );
  });
});
