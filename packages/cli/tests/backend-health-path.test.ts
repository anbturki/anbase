import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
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
  ExecError,
  exec,
  MANIFEST_PATH,
  type Manifest,
  planUpgrade,
  readManifest,
  recordModule,
  revert,
  run,
} from "@anbase/scaffold";
import { AnswerError, parseAnswers, withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
import { removeCommand } from "../src/commands/remove";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { DEFAULT_FORMATTER } from "../src/formatter";
import type { BuiltInModuleId } from "../src/module-ids";
import authModule from "../src/modules/auth";
import backendModule from "../src/modules/backend";
import {
  healthPath,
  recordedHealthPathUnder,
} from "../src/modules/backend/health";
import backendWorkersModule from "../src/modules/backend-workers";
import { outcomeExit } from "../src/results/command-io";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
];
const ROUTES = "apps/backend/src/routes/index.ts";
const ENTRY = "apps/backend/src/index.ts";
const APP = "apps/backend/src/app.ts";
const CUSTOM = "/api/healthz";
const EXTRA_PATHS = "/metrics,/api/ready";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

// What backend 0.4.0 wrote, before the path was an answer.
const ROUTES_BEFORE = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" }));
`;
const ENTRY_BEFORE = `import { accessLogPlugin, createElysiaApp, errorPlugin, requestIdPlugin } from "@anbase/elysia";
import { createLogger } from "@anbase/logger";
import { config } from "@demo/shared/config";
import { routes } from "./routes";

const logger = createLogger({ name: "api", level: config.log.level });

const { app, serve } = createElysiaApp("bun", (server) =>
  server
    .use(requestIdPlugin)
    .use(errorPlugin(logger))
    .use(accessLogPlugin(logger, { skipPaths: ["/healthz"] }))
    .use(routes),
);

export { app };
export type App = typeof app;

if (import.meta.main) {
  serve(config.server.port);
}
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-backend-health-path-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function init(
  ids: readonly BuiltInModuleId[] = API,
  answers: Record<string, Answers> = {},
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => OK;
  const modules = modulesByIds(ids);
  await run(ctx, modules, {
    answers: withDefaultAnswers(modules, answers),
    skipApplied: true,
  });
}

function local(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

function upgrade(apply: boolean, answers: string[] = []) {
  return upgradeCommand({
    moduleIds: [],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

async function recordedHealthPath(): Promise<unknown> {
  return (await manifest()).modules.backend?.answers?.healthPath;
}

type ModuleEntry = NonNullable<Manifest["modules"][string]>;

function editManifest(
  edit: (backend: ModuleEntry, answers: Answers) => void,
): void {
  const path = join(dir, MANIFEST_PATH);
  const recorded = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  const backend = recorded.modules.backend;
  if (!backend?.answers) throw new Error("no backend answers");
  edit(backend, backend.answers);
  writeFileSync(path, `${JSON.stringify(recorded, null, 2)}\n`);
}

async function ownedStatus(path: string): Promise<string | undefined> {
  const plan = await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: listBuiltInModules(),
    merger: createGitMerger(),
    format: noFormat,
  });
  return plan.files.find((file) => file.path === path)?.status;
}

describe("backend.healthPath", () => {
  test("the default renders exactly what backend 0.4.0 wrote, and is recorded", async () => {
    await init();
    expect(local(ROUTES)).toBe(ROUTES_BEFORE);
    expect(local(ENTRY)).toBe(ENTRY_BEFORE);
    expect(await recordedHealthPath()).toBe("/healthz");
  });

  test("a custom path moves the route and the access-log skip together", async () => {
    await init(API, { backend: { healthPath: CUSTOM } });
    expect(local(ROUTES)).toContain(
      `.get("${CUSTOM}", () => ({ status: "ok" }))`,
    );
    expect(local(ROUTES)).not.toContain('"/healthz"');
    expect(local(ENTRY)).toContain(`skipPaths: ["${CUSTOM}"]`);
    expect(await recordedHealthPath()).toBe(CUSTOM);
  });

  test("with no extension file the barrel uses the custom path too", async () => {
    await init(API, { backend: { healthPath: CUSTOM, extensionFile: "" } });
    expect(local(ROUTES)).toBe(`import { Elysia } from "elysia";

export const routes = new Elysia().get("${CUSTOM}", () => ({ status: "ok" }));
`);
  });

  test("backend-workers moves a custom entry into src/app.ts with the same path", async () => {
    await init([...API, "backend-workers"], {
      backend: { healthPath: CUSTOM },
    });
    expect(local(APP)).toContain(`skipPaths: ["${CUSTOM}"]`);
    expect(local(ENTRY)).not.toContain("skipPaths");
  });

  test("backend-workers added later still recognises the custom entry as generated", async () => {
    await init(API, { backend: { healthPath: CUSTOM } });
    await init([...API, "backend-workers"]);
    expect(local(APP)).toContain(`skipPaths: ["${CUSTOM}"]`);
    expect(local(ENTRY)).not.toContain("skipPaths");
  });

  test("--answer takes plain lowercase paths and refuses anything else", () => {
    const good = [
      CUSTOM,
      "/__health",
      "/_status",
      "/.well-known/health",
      "/a.b/c-d_e",
    ];
    const bad = [
      "healthz",
      "/Healthz",
      "/healthz/",
      "/api/:id",
      "/api/*",
      "/../x",
      "/a/../b",
      "/..",
      "/.",
      "/a/./b",
      '/a"b',
      "/a\\b",
      "/",
      "//x",
      "/a,b",
    ];
    for (const value of good) {
      expect(
        parseAnswers([`backend.healthPath=${value}`], [backendModule]),
      ).toEqual({ backend: { healthPath: value } });
    }
    for (const value of bad) {
      expect(() =>
        parseAnswers([`backend.healthPath=${value}`], [backendModule]),
      ).toThrow(AnswerError);
    }
  });

  test("--answer refuses a health path under a generated mount", () => {
    const colliding = [
      "/api/auth",
      "/api/auth/healthz",
      "/api/webhooks",
      "/api/webhooks/healthz",
      "/auth",
      "/auth/healthz",
    ];
    for (const value of colliding) {
      expect(() =>
        parseAnswers([`backend.healthPath=${value}`], [backendModule]),
      ).toThrow(/generated routes use/);
    }
    for (const value of ["/api/authz", "/api/webhooks-health", "/authz"]) {
      expect(
        parseAnswers([`backend.healthPath=${value}`], [backendModule]),
      ).toEqual({ backend: { healthPath: value } });
    }
  });

  test("a health path under the project's recorded auth prefix is refused", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    recordModule(ctx.manifest, "auth", "0.9.0", {
      publishedPrefix: "/account",
    });
    expect(() => healthPath(ctx, { healthPath: "/account/healthz" })).toThrow(
      /is under \/account/,
    );
    expect(healthPath(ctx, { healthPath: "/accounts/healthz" })).toBe(
      "/accounts/healthz",
    );
  });

  test("a hand-edited manifest value is refused before anything is written", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.healthPath = '/x"); evil("';
    });
    const before = local(ROUTES);

    const errors = spyOn(console, "error").mockImplementation(() => {});
    expect(await upgrade(true)).toBe(1);
    const printed = errors.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(printed).toContain("recorded answer backend.healthPath takes");
    expect(printed).toContain("Nothing was written or recorded.");
    expect(local(ROUTES)).toBe(before);
  });
});

describe("upgrading an existing project", () => {
  test("a project recorded before the answer existed renders unchanged", async () => {
    await init();
    editManifest((backend, answers) => {
      backend.version = "0.4.0";
      delete answers.healthPath;
    });

    expect(await ownedStatus(ROUTES)).toBe("unchanged");
    expect(await ownedStatus(ENTRY)).toBe("unchanged");
  });

  test("upgrade --answer backend.healthPath moves the route and the log skip", async () => {
    await init();
    expect(await upgrade(true, [`backend.healthPath=${CUSTOM}`])).toBe(0);
    expect(local(ROUTES)).toContain(`.get("${CUSTOM}"`);
    expect(local(ENTRY)).toContain(`skipPaths: ["${CUSTOM}"]`);
    expect(await recordedHealthPath()).toBe(CUSTOM);
  });

  test("upgrade --answer merges with the project's own edit to the barrel", async () => {
    await init();
    const ownLine = "// Project note.\n";
    writeFileSync(join(dir, ROUTES), `${ownLine}${local(ROUTES)}`);
    expect(await upgrade(true, [`backend.healthPath=${CUSTOM}`])).toBe(0);
    expect(local(ROUTES)).toContain(ownLine);
    expect(local(ROUTES)).toContain(`.get("${CUSTOM}"`);
  });

  test("upgrade moves src/app.ts on a Worker backend", async () => {
    await init([...API, "backend-workers"]);
    expect(local(APP)).toContain('skipPaths: ["/healthz"]');
    expect(await upgrade(true, [`backend.healthPath=${CUSTOM}`])).toBe(0);
    expect(local(APP)).toContain(`skipPaths: ["${CUSTOM}"]`);
    expect(local(ROUTES)).toContain(`.get("${CUSTOM}"`);
  });
});

describe("backend.logSkipPaths", () => {
  const EXTRA = EXTRA_PATHS;
  const LIST = `skipPaths: ["${CUSTOM}", "/metrics", "/api/ready"]`;

  test("extra paths follow the health path in the access log", async () => {
    await init(API, { backend: { healthPath: CUSTOM, logSkipPaths: EXTRA } });
    expect(local(ENTRY)).toContain(LIST);
    expect((await manifest()).modules.backend?.answers?.logSkipPaths).toBe(
      EXTRA,
    );
  });

  test("a path equal to the health path is listed once", async () => {
    await init(API, { backend: { logSkipPaths: "/healthz,/metrics" } });
    expect(local(ENTRY)).toContain('skipPaths: ["/healthz", "/metrics"]');
  });

  test("--answer checks each path", () => {
    for (const value of ["", "/metrics", "/a,/b.c,/_d"]) {
      expect(
        parseAnswers([`backend.logSkipPaths=${value}`], [backendModule]),
      ).toEqual({ backend: { logSkipPaths: value } });
    }
    for (const value of [
      "/a,",
      ",/a",
      "/a,,/b",
      "/a, /b",
      "/a,b",
      '/a,/b"',
      "/a/../b",
    ]) {
      expect(() =>
        parseAnswers([`backend.logSkipPaths=${value}`], [backendModule]),
      ).toThrow(AnswerError);
    }
  });

  test("backend-workers carries the list into src/app.ts", async () => {
    await init([...API, "backend-workers"], {
      backend: { healthPath: CUSTOM, logSkipPaths: EXTRA },
    });
    expect(local(APP)).toContain(LIST);
    expect(local(ENTRY)).not.toContain("skipPaths");
  });

  test("an entry rendered before the answers changed is still shared, with its own list", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.logSkipPaths = "/metrics";
    });
    await init([...API, "backend-workers"]);
    expect(local(APP)).toContain('skipPaths: ["/healthz"]');
    expect(local(ENTRY)).not.toContain("skipPaths");
  });

  test("upgrade --answer backend.logSkipPaths moves the list on a Worker backend", async () => {
    await init([...API, "backend-workers"]);
    expect(await upgrade(true, [`backend.logSkipPaths=${EXTRA}`])).toBe(0);
    expect(local(APP)).toContain(
      'skipPaths: ["/healthz", "/metrics", "/api/ready"]',
    );
  });
});

describe("anbase remove backend-workers", () => {
  test("puts the custom path and list back inline", async () => {
    await init([...API, "backend-workers"], {
      backend: { healthPath: CUSTOM, logSkipPaths: EXTRA_PATHS },
    });
    expect(
      await removeCommand({ moduleId: "backend-workers", yes: true, cwd: dir }),
    ).toBe(0);
    expect(existsSync(join(dir, APP))).toBe(false);
    expect(local(ENTRY)).toContain(
      `skipPaths: ["${CUSTOM}", "/metrics", "/api/ready"]`,
    );
  });

  test("an entry moved before the answers changed goes back inline with its own list", async () => {
    await init([...API, "backend-workers"]);
    editManifest((_backend, answers) => {
      answers.logSkipPaths = "/metrics";
    });
    expect(
      await removeCommand({ moduleId: "backend-workers", yes: true, cwd: dir }),
    ).toBe(0);
    expect(existsSync(join(dir, APP))).toBe(false);
    expect(local(ENTRY)).toBe(ENTRY_BEFORE);
  });

  test("a bad hand-edited answer is refused before any hook writes", async () => {
    await init([...API, "backend-workers"]);
    editManifest((_backend, answers) => {
      answers.healthPath = "/api/auth/x";
    });
    const app = local(APP);
    const entry = local(ENTRY);
    expect(
      await removeCommand({ moduleId: "backend-workers", yes: true, cwd: dir }),
    ).toBe(1);
    expect(local(APP)).toBe(app);
    expect(local(ENTRY)).toBe(entry);
    expect((await manifest()).modules["backend-workers"]).toBeDefined();
  });
});

describe("with the project's biome formatting the files", () => {
  const LONG = "/api/metrics,/api/ready,/api/live";
  const PATHS = [CUSTOM, "/api/metrics", "/api/ready", "/api/live"];
  const REPO_NODE_MODULES = join(import.meta.dir, "../../../node_modules");
  const API_MODULES = modulesByIds(API);
  const WITH_WORKERS = modulesByIds([...API, "backend-workers"]);
  let formatted: string[];

  async function formattingCtx() {
    symlinkSync(REPO_NODE_MODULES, join(dir, "node_modules"));
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    formatted = [];
    ctx.exec = async (cmd, args, opts) => {
      if (cmd !== DEFAULT_FORMATTER.command) return OK;
      if (opts?.stdin !== undefined)
        formatted.push(`${args.at(-1)}${opts.stdin}`);
      return await exec(cmd, args, { ...opts, cwd: dir, silent: true });
    };
    return ctx;
  }

  async function initFormatted(ctx: Ctx, backend: Answers): Promise<void> {
    await run(ctx, API_MODULES, {
      answers: withDefaultAnswers(API_MODULES, { backend }),
      formatter: DEFAULT_FORMATTER,
    });
  }

  /** Rewrites biome.json, then formats the project with it, as a project would. */
  async function reconfigure(edit: (config: Record<string, unknown>) => void) {
    const path = join(dir, "biome.json");
    const config = JSON.parse(readFileSync(path, "utf8")) as Record<
      string,
      unknown
    >;
    edit(config);
    writeFileSync(path, JSON.stringify(config, null, 2));
    await exec(DEFAULT_FORMATTER.command, [...DEFAULT_FORMATTER.args], {
      cwd: dir,
      silent: true,
    }).catch(() => undefined);
  }

  async function addAndRemoveWorkers(ctx: Ctx): Promise<void> {
    await run(ctx, WITH_WORKERS, {
      answers: withDefaultAnswers(WITH_WORKERS, {}),
      skipApplied: true,
      formatter: DEFAULT_FORMATTER,
    });
    expect(existsSync(join(dir, APP))).toBe(true);
    expect(local(ENTRY)).not.toContain("skipPaths");
    listsEvery(APP);

    await revert(ctx, backendWorkersModule, {
      resolveModule: (id) => WITH_WORKERS.find((module) => module.id === id),
    });
    expect(existsSync(join(dir, APP))).toBe(false);
    listsEvery(ENTRY);
  }

  function listsEvery(path: string): void {
    for (const skipped of PATHS) expect(local(path)).toMatch(skipped);
  }

  test("a long list biome wrapped still moves to src/app.ts and back", async () => {
    const ctx = await formattingCtx();
    await initFormatted(ctx, { healthPath: CUSTOM, logSkipPaths: LONG });
    expect(local(ENTRY)).not.toContain("accessLogPlugin(logger, { skipPaths");
    await addAndRemoveWorkers(ctx);
    expect(formatted.length).toBe(new Set(formatted).size);
  });

  test("single quotes from the project's biome config are generated too", async () => {
    const ctx = await formattingCtx();
    await initFormatted(ctx, { healthPath: CUSTOM, logSkipPaths: LONG });
    await reconfigure((config) => {
      config.javascript = { formatter: { quoteStyle: "single" } };
    });
    expect(local(ENTRY)).toContain(`'${CUSTOM}'`);
    await addAndRemoveWorkers(ctx);
  });

  test("a config that extends another file is honoured, shared entry included", async () => {
    const ctx = await formattingCtx();
    await initFormatted(ctx, { healthPath: CUSTOM, logSkipPaths: LONG });
    writeFileSync(
      join(dir, "base.json"),
      JSON.stringify({ formatter: { lineWidth: 40 } }),
    );
    await reconfigure((config) => {
      config.extends = ["./base.json"];
      config.formatter = {
        enabled: true,
        indentStyle: "space",
        indentWidth: 2,
      };
    });
    await addAndRemoveWorkers(ctx);
  });

  test("a biome failure is reported as such, not as local changes", async () => {
    await init(API, { backend: { healthPath: CUSTOM } });
    writeFileSync(join(dir, ENTRY), local(ENTRY).replace("\n\n", "\n\n\n"));
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    ctx.exec = async (cmd, args) => {
      if (cmd !== DEFAULT_FORMATTER.command) return OK;
      throw new ExecError("failed", cmd, args, 1, "", "biome exploded");
    };
    await expect(
      run(ctx, WITH_WORKERS, {
        answers: withDefaultAnswers(WITH_WORKERS, {}),
        skipApplied: true,
      }),
    ).rejects.toThrow(/project's biome failed: biome exploded/);
    expect(existsSync(join(dir, APP))).toBe(false);
  });
});

describe("recorded answers other commands read", () => {
  function add(moduleId: string, force: boolean, answers: string[] = []) {
    return addCommand({
      moduleId,
      yes: true,
      force,
      cwd: dir,
      answers,
      modules: listBuiltInModules(),
      exec: async () => OK,
    }).then(outcomeExit);
  }

  test("add refuses a bad recorded answer of a module whose hook it runs", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.logSkipPaths = "/a,,/b";
    });
    expect(await add("backend-workers", false)).toBe(1);
    expect(existsSync(join(dir, APP))).toBe(false);
    expect((await manifest()).modules["backend-workers"]).toBeUndefined();
  });

  test("add refuses a recorded health path under the recorded auth prefix, as an answer error", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.healthPath = "/account/healthz";
    });
    const path = join(dir, MANIFEST_PATH);
    const recorded = JSON.parse(readFileSync(path, "utf8")) as Manifest;
    recordModule(recorded, "auth", "0.9.0", { publishedPrefix: "/account" });
    writeFileSync(path, JSON.stringify(recorded, null, 2));
    const errors = spyOn(console, "error");
    expect(await add("backend-workers", false)).toBe(1);
    const printed = errors.mock.calls.flat().join(" ");
    expect(printed).toContain(
      "recorded answer backend.healthPath=/account/healthz: it is under /account",
    );
    expect(existsSync(join(dir, APP))).toBe(false);
  });

  test("a recorded null counts as unset", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.healthPath = null;
      answers.logSkipPaths = null;
    });
    expect(await add("backend-workers", false)).toBe(0);
    expect(local(APP)).toContain('skipPaths: ["/healthz"]');
  });

  test("add --force --answer replaces a bad recorded answer instead of refusing", async () => {
    await init();
    editManifest((_backend, answers) => {
      answers.healthPath = "/Bad";
    });
    expect(await add("backend", true, [`backend.healthPath=${CUSTOM}`])).toBe(
      0,
    );
    expect(await recordedHealthPath()).toBe(CUSTOM);
  });

  test("auth refuses a published prefix that covers the recorded health path", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "full",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    recordModule(ctx.manifest, "backend", "0.5.0", {
      healthPath: "/account/healthz",
    });
    await expect(
      authModule.apply(ctx, { publishedPrefix: "/account" }),
    ).rejects.toThrow(
      "publishedPrefix /account covers the backend health path /account/healthz",
    );
    expect(recordedHealthPathUnder(ctx, "/accounts")).toBeUndefined();
  });
});
