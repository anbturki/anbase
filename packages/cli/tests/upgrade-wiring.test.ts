import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createGitMerger,
  createLogger,
  type Manifest,
  type Module,
  planUpgrade,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { MIGRATION_URL_ENV_ANSWER } from "../src/modules/db/app-role-answers";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";

const API_WITH_TURBO: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "turborepo",
];
const TURBO_JSON = "turbo.json";
const MIGRATION_ENV = "DATABASE_MIGRATION_URL";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const offline: UpgradeExec = async () => OK;

const LAYOUT = "apps/client/src/app/layout.tsx";

const CREATE_NEXT_APP_STUB: Record<string, string> = {
  "apps/client/package.json": '{ "name": "client" }\n',
  "apps/client/next.config.ts": "export default {};\n",
  "apps/client/src/app/globals.css": '@import "tailwindcss";\n',
  [LAYOUT]: [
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
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-upgrade-wiring-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  logSpy.mockClear();
  errorSpy.mockClear();
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function init(modules: readonly Module[], preset: string): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset,
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async (_cmd, args) => {
    if (args.some((a) => a.startsWith("create-next-app"))) {
      for (const [path, content] of Object.entries(CREATE_NEXT_APP_STUB)) {
        await Bun.write(join(dir, path), content);
      }
    }
    return OK;
  };
  await run(ctx, modules);
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

function upgrade(
  flags: {
    moduleIds?: string[];
    answers?: string[];
    apply?: boolean;
    wiring?: boolean;
    modules?: readonly AnswerableModule[];
  } = {},
) {
  return upgradeCommand({
    moduleIds: flags.moduleIds ?? [],
    apply: flags.apply ?? false,
    adopt: [],
    keep: [],
    take: [],
    answers: flags.answers ?? [],
    assumeDefaults: false,
    wiring: flags.wiring,
    cwd: dir,
    modules: flags.modules ?? listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: offline,
  }).then(outcomeExit);
}

function turboTestEnv(): string[] {
  const config = JSON.parse(readFileSync(join(dir, TURBO_JSON), "utf8"));
  return config.tasks.test?.passThroughEnv ?? [];
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("upgrade <module> re-renders the files wired to it", () => {
  test("upgrade db --answer db.migrationUrlEnv=... --apply updates turbo.json in one pass", async () => {
    await init(modulesByIds(API_WITH_TURBO), "api");
    expect(turboTestEnv()).not.toContain(MIGRATION_ENV);

    const code = await upgrade({
      moduleIds: ["db"],
      answers: [`db.${MIGRATION_URL_ENV_ANSWER}=${MIGRATION_ENV}`],
      apply: true,
    });

    const errors = errorSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errors).toBe("");
    expect(code).toBe(0);
    expect(turboTestEnv()).toContain(MIGRATION_ENV);
  });

  test("--no-wiring limits the plan to db's own files", async () => {
    await init(modulesByIds(API_WITH_TURBO), "api");
    const code = await upgrade({
      moduleIds: ["db"],
      answers: [`db.${MIGRATION_URL_ENV_ANSWER}=${MIGRATION_ENV}`],
      apply: true,
      wiring: false,
    });
    expect(code).toBe(0);
    expect(turboTestEnv()).not.toContain(MIGRATION_ENV);
  });
});

describe("upgrade writes project entries on the project's own tasks", () => {
  function lintTask(): Record<string, unknown> | undefined {
    const config = JSON.parse(readFileSync(join(dir, TURBO_JSON), "utf8"));
    return config.tasks.lint;
  }

  test("turborepo.env=lint:... is written on apply and retired when dropped", async () => {
    await init(modulesByIds(API_WITH_TURBO), "api");
    const config = JSON.parse(readFileSync(join(dir, TURBO_JSON), "utf8"));
    config.tasks = { lint: { dependsOn: ["^lint"] }, ...config.tasks };
    writeFileSync(
      join(dir, TURBO_JSON),
      `${JSON.stringify(config, null, 2)}\n`,
    );

    const added = await upgrade({
      answers: ["turborepo.env=lint:LINT_LEVEL"],
      apply: true,
    });
    expect(errorSpy.mock.calls.map((c) => c.join(" ")).join("\n")).toBe("");
    expect(added).toBe(0);
    expect(lintTask()).toEqual({ dependsOn: ["^lint"], env: ["LINT_LEVEL"] });

    const dropped = await upgrade({
      answers: ["turborepo.env="],
      apply: true,
    });
    expect(dropped).toBe(0);
    expect(lintTask()).toEqual({ dependsOn: ["^lint"] });
  });
});

/** The built-in module, reporting a newer version than the one applied. */
function newer(id: BuiltInModuleId): Module {
  const [mod] = modulesByIds([id]);
  if (!mod) throw new Error(`no module ${id}`);
  return { ...mod, version: "99.0.0" };
}

describe("upgrade --apply records module versions", () => {
  test("the dry run lists them and --apply writes them", async () => {
    await init(modulesByIds(API_WITH_TURBO), "api");
    const before = await manifest();
    const modules = listBuiltInModules().map((m) =>
      m.id === "shared" ? newer("shared") : m,
    );

    expect(await upgrade({ modules })).toBe(0);
    expect(printed()).toContain("Module versions --apply records (1):");
    expect(printed()).toContain(
      `shared v${before.modules.shared?.version} -> v99.0.0`,
    );
    expect((await manifest()).modules.shared?.version).toBe(
      before.modules.shared?.version ?? "",
    );

    expect(await upgrade({ modules, apply: true })).toBe(0);
    expect((await manifest()).modules.shared?.version).toBe("99.0.0");
  });
});

describe("the patched-file report lists every patched manifest entry", () => {
  test("a full preset's report covers the manifest's patched count, unrendered ones marked", async () => {
    await init(modulesByIds(PRESETS.full.modules), "full");
    const m = await manifest();
    const plan = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
    });
    const patchedInManifest = Object.entries(m.files)
      .filter(([, entry]) => entry.kind === "patched")
      .map(([path]) => path)
      .sort();
    const reported = [...plan.patched, ...plan.unrendered]
      .map((f) => f.path)
      .sort();
    expect(reported).toEqual(patchedInManifest);

    expect(await upgrade()).toBe(0);
    const report = printed();
    expect(report).toContain(`Patched files (${patchedInManifest.length})`);
    for (const path of patchedInManifest) expect(report).toContain(path);
    expect(plan.unrendered).toContainEqual({
      path: LAYOUT,
      module: "query",
      ancestor: false,
    });
    expect(report).toMatch(
      /unrendered\s+apps\/client\/src\/app\/layout\.tsx \S*\(query\)\S* \S*no base/,
    );
  });
});
