import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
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
  createCtx,
  createLogger,
  filesOfKind,
  MANIFEST_PATH,
  type Manifest,
  ModuleApplyError,
  prompts,
  readManifest,
  run,
  writeBase,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { doctorCommand } from "../src/commands/doctor";
import { removeCommand } from "../src/commands/remove";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { mountAuthRoutes } from "../src/modules/auth";
import { switchDbIndex } from "../src/modules/db/seeded";
import {
  DB_INDEX_BEFORE_EXTENSION,
  dbIndex,
  WORKER_DB_INDEX_BEFORE_EXTENSION,
  workerDbIndex,
} from "../src/modules/db/sources";
import { outcomeExit } from "../src/results/command-io";

const ROUTES = "apps/backend/src/routes/index.ts";
const ROUTES_SEED = "apps/backend/src/routes/app.ts";
const CONFIG = "packages/shared/config/index.ts";
const CONFIG_SEED = "packages/shared/config/app.ts";
const DB_INDEX = "packages/db/src/index.ts";
const DB_SEED = "packages/db/src/app.ts";
const SCHEMAS = "packages/db/src/schemas/index.ts";
const SCHEMAS_SEED = "packages/db/src/schemas/app.ts";
const API = ["base", "biome", "anbase", "shared", "db", "backend"];
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-extension-points-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function init(
  ids: readonly string[] = API,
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
  await run(ctx, modulesByIds(ids), { answers });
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

describe("seeded extension points", () => {
  test("each owned barrel imports a seeded sibling", async () => {
    await init();
    expect(local(ROUTES)).toBe(`import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" }));
`);
    expect(
      local(ROUTES_SEED),
    ).toBe(`// Project-owned: anbase wrote this file once and never changes it.
import { Elysia } from "elysia";

export const appRoutes = new Elysia({ name: "appRoutes" });
`);
    expect(local(CONFIG)).toContain('import { appConfig } from "./app";');
    expect(local(CONFIG)).toContain("  app: appConfig,\n} as const;");
    expect(local(CONFIG_SEED)).toContain(
      "export const appConfig = {} as const;",
    );
    expect(local(DB_INDEX)).toBe(`export * from "./app";
export { database } from "./client";
export * from "./schemas";
`);
    expect(local(SCHEMAS)).toContain('export * from "./app";\n');
    expect(local(SCHEMAS)).not.toContain("export {};");
    expect(local(DB_SEED)).toContain("export {};");
    expect(filesOfKind(await manifest(), "seeded")).toEqual(
      [CONFIG_SEED, ROUTES_SEED, DB_SEED, SCHEMAS_SEED].sort(),
    );
  });

  test("answers rename the file and the export", async () => {
    await init(API, {
      backend: { extensionFile: "project", extensionExport: "projectRoutes" },
      shared: { extensionFile: "project", extensionExport: "projectConfig" },
      db: { extensionFile: "project" },
    });
    expect(local(ROUTES)).toContain(
      'import { projectRoutes } from "./project";',
    );
    expect(local(ROUTES)).toContain(".use(projectRoutes)");
    expect(local("apps/backend/src/routes/project.ts")).toContain(
      "export const projectRoutes = new Elysia",
    );
    expect(local(CONFIG)).toContain("  project: projectConfig,");
    expect(local(DB_INDEX)).toContain('export * from "./project";');
    expect(existsSync(join(dir, "packages/db/src/schemas/project.ts"))).toBe(
      true,
    );
    expect(existsSync(join(dir, ROUTES_SEED))).toBe(false);
  });

  test.each([
    ["backend", { extensionFile: "auth" }, "already used by generated code"],
    [
      "backend",
      { extensionExport: "routes" },
      "already used by generated code",
    ],
    ["shared", { extensionFile: "log" }, "already used by generated code"],
    ["db", { extensionFile: "client" }, "already used by generated code"],
    ["db", { extensionFile: "iNdex" }, "already used by generated code"],
    ["backend", { extensionFile: "aUth" }, "already used by generated code"],
    ["db", { extensionFile: "My-File" }, "a camelCase file name"],
  ])("%p rejects %p", async (id, answers, message) => {
    const failure = init(API, { [id]: answers });
    await expect(failure).rejects.toBeInstanceOf(ModuleApplyError);
    await expect(init(API, { [id]: answers })).rejects.toThrow(message);
  });

  test("auth mounts next to the project's routes", async () => {
    await init();
    expect(mountAuthRoutes(local(ROUTES))).toContain(
      ".use(authRoutes).use(appRoutes)",
    );
  });
});

// The barrels as they were before extension points, from the modules'
// previous templates.
const ROUTES_BEFORE_EXTENSION = `import { Elysia } from "elysia";

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;

const BEFORE_EXTENSION: Readonly<Record<string, string>> = {
  [ROUTES]: ROUTES_BEFORE_EXTENSION,
  [CONFIG]: `import { blankAsUnset, loadEnv } from "@anbase/env";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: blankAsUnset(z.string()),
  TRUSTED_ORIGINS: z.string().default(""),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

const env = loadEnv(schema);

export const config = {
  env: {
    nodeEnv: env.NODE_ENV,
    isDevelopment: env.NODE_ENV !== "production",
    isProduction: env.NODE_ENV === "production",
  },
  server: {
    port: env.PORT,
  },
  database: {
    url: env.DATABASE_URL,
  },
  cors: {
    origins: env.TRUSTED_ORIGINS.split(",").filter((origin) => origin.length > 0),
  },
  log: {
    level: env.LOG_LEVEL,
  },
} as const;
`,
  [DB_INDEX]: `export { database } from "./client";
export * from "./schemas";
`,
  [SCHEMAS]: `// Drizzle table schemas live here. One file per table or domain
// (e.g. user.ts, account.ts). Each file exports its pgTable instance
// and any inferred types, then re-export from this barrel. @anbase/db's
// primaryId/timestamps/softDelete column helpers cover the common columns.
//
// Example:
//   export * from "./user";
export {};
`,
};

const OFF = { extensionFile: "" };

describe("extensionFile='' turns an extension point off", () => {
  test("renders exactly the pre-extension barrels and seeds nothing", async () => {
    await init(API, { backend: OFF, shared: OFF, db: OFF });
    for (const [path, before] of Object.entries(BEFORE_EXTENSION)) {
      expect(local(path)).toBe(before);
    }
    for (const seed of [ROUTES_SEED, CONFIG_SEED, DB_SEED, SCHEMAS_SEED]) {
      expect(existsSync(join(dir, seed))).toBe(false);
    }
    expect(filesOfKind(await manifest(), "seeded")).toEqual([]);
  });

  test("each point turns off on its own", async () => {
    await init(API, { backend: OFF });
    expect(local(ROUTES)).toBe(ROUTES_BEFORE_EXTENSION);
    expect(existsSync(join(dir, ROUTES_SEED))).toBe(false);
    expect(local(CONFIG)).toContain("  app: appConfig,");
    expect(local(DB_INDEX)).toContain('export * from "./app";');
  });

  test("the empty answer is accepted from the command line", () => {
    const [backend] = modulesByIds(["backend"]);
    if (!backend) throw new Error("no backend module");
    expect(parseAnswers(["backend.extensionFile="], [backend])).toEqual({
      backend: { extensionFile: "" },
    });
  });

  test("the db barrel switches runtimes with the point off", async () => {
    writeFileSync(join(dir, "index.ts"), DB_INDEX_BEFORE_EXTENSION);
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    await switchDbIndex(ctx, "index.ts", OFF, "worker");
    expect(local("index.ts")).toBe(WORKER_DB_INDEX_BEFORE_EXTENSION);
  });

  test("upgrade with an empty extensionFile moves the barrel back and keeps the seeded file", async () => {
    await init();
    const seeded = local(ROUTES_SEED);
    expect(await upgrade(true, ["backend.extensionFile="])).toBe(0);
    expect(local(ROUTES)).toBe(ROUTES_BEFORE_EXTENSION);
    expect(local(ROUTES_SEED)).toBe(seeded);
    expect((await manifest()).modules.backend?.answers?.extensionFile).toBe("");
  });

  test("auth still mounts on the barrel without the extension", async () => {
    await init(API, { backend: OFF });
    expect(mountAuthRoutes(local(ROUTES))).toContain(
      "new Elysia().use(authRoutes).get(",
    );
  });
});

// What a project scaffolded before extension points looks like: barrels
// without the import, stored as their base, and no seeded files.
async function withoutExtensionPoints(): Promise<void> {
  const before: Record<string, string> = {
    [ROUTES]: local(ROUTES)
      .replace('import { appRoutes } from "./app";\n', "")
      .replace(".use(appRoutes)", ""),
    [CONFIG]: local(CONFIG)
      .replace('import { appConfig } from "./app";\n', "")
      .replace("  app: appConfig,\n", ""),
    [DB_INDEX]: local(DB_INDEX).replace('export * from "./app";\n', ""),
    [SCHEMAS]: local(SCHEMAS).replace(
      'export * from "./app";\n',
      "export {};\n",
    ),
  };
  for (const [path, content] of Object.entries(before)) {
    writeFileSync(join(dir, path), content);
    await writeBase(dir, path, content);
  }
  const m = await manifest();
  for (const path of [ROUTES_SEED, CONFIG_SEED, DB_SEED, SCHEMAS_SEED]) {
    rmSync(join(dir, path));
    delete m.files[path];
  }
  writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
}

describe("upgrading an existing project", () => {
  test("adds each seeded file and its import line, then never touches the file", async () => {
    await init();
    await withoutExtensionPoints();

    expect(await upgrade(true)).toBe(0);
    expect(local(ROUTES)).toContain(".use(appRoutes)");
    expect(local(CONFIG)).toContain("app: appConfig");
    expect(local(DB_INDEX)).toContain('export * from "./app";');
    expect(local(ROUTES_SEED)).toContain("export const appRoutes");
    expect(filesOfKind(await manifest(), "seeded")).toHaveLength(4);

    const mine = `import { Elysia } from "elysia";

export const appRoutes = new Elysia({ name: "appRoutes" }).get("/mine", () => "ok");
`;
    writeFileSync(join(dir, ROUTES_SEED), mine);
    expect(await upgrade(true)).toBe(0);
    expect(local(ROUTES_SEED)).toBe(mine);
  });
});

describe("doctor and remove", () => {
  test("doctor lists seeded files by path", async () => {
    await init();
    const log = spyOn(console, "log").mockImplementation(() => {});
    expect(await doctorCommand({ cwd: dir })).toBe(0);
    const out = log.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(out).toContain(
      "seeded (yours: written once, never changed by anbase): 4 file(s)",
    );
    expect(out).toContain(ROUTES_SEED);
  });

  test("remove --yes keeps the module's seeded files", async () => {
    await init(["base", "anbase", "shared", "backend"]);
    writeFileSync(join(dir, ROUTES_SEED), "project code\n");
    expect(
      await removeCommand({ moduleId: "backend", yes: true, cwd: dir }),
    ).toBe(0);
    expect(existsSync(join(dir, ROUTES))).toBe(false);
    expect(local(ROUTES_SEED)).toBe("project code\n");
  });

  test("remove asks before deleting seeded files", async () => {
    await init(["base", "anbase", "shared", "backend"]);
    const confirm = spyOn(prompts, "confirm").mockResolvedValue(true);
    expect(
      await removeCommand({ moduleId: "backend", yes: false, cwd: dir }),
    ).toBe(0);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[1]?.[0].initialValue).toBe(false);
    expect(existsSync(join(dir, ROUTES_SEED))).toBe(false);
    confirm.mockRestore();
  });
});

describe("the db barrel on the backend Worker", () => {
  async function barrelCtx(content: string) {
    writeFileSync(join(dir, "index.ts"), content);
    return await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
  }

  test.each([
    ["the default extension", {}, dbIndex("app"), workerDbIndex("app")],
    [
      "a renamed extension",
      { extensionFile: "project" },
      dbIndex("project"),
      workerDbIndex("project"),
    ],
    [
      "a barrel from before extension points",
      {},
      DB_INDEX_BEFORE_EXTENSION,
      WORKER_DB_INDEX_BEFORE_EXTENSION,
    ],
  ])("%s switches both ways", async (_, answers, bun, worker) => {
    const ctx = await barrelCtx(bun);
    await switchDbIndex(ctx, "index.ts", answers, "worker");
    expect(local("index.ts")).toBe(worker);
    await switchDbIndex(ctx, "index.ts", answers, "bun");
    expect(local("index.ts")).toBe(bun);
  });

  test("an edited barrel is left alone", async () => {
    const edited = `${dbIndex("app")}export * from "./mine";\n`;
    const ctx = await barrelCtx(edited);
    await switchDbIndex(ctx, "index.ts", {}, "worker");
    expect(local("index.ts")).toBe(edited);
  });
});
