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
  type Ctx,
  createCtx,
  createGitMerger,
  createLogger,
  type Module,
  planUpgrade,
  readManifest,
  recordModule,
  revert,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import {
  findBuiltInModule,
  listBuiltInModules,
  modulesByIds,
  withTaskEnvSources,
} from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";

function builtInModule(id: string): Module {
  const found = findBuiltInModule(id);
  if (!found) throw new Error(`no ${id} module`);
  return found;
}

const turborepoModule = builtInModule("turborepo");

const TURBO = "turbo.json";

// turbo.json as turborepo 0.1.0 wrote it, before task env and inputs.
const PREVIOUS_TURBO_JSON = `{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "build": {
      "dependsOn": [
        "^build"
      ],
      "outputs": [
        "dist/**",
        ".next/**",
        "!.next/cache/**",
        "!.next/dev/**"
      ]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "typecheck": {
      "dependsOn": [
        "^typecheck"
      ]
    },
    "test": {
      "dependsOn": [
        "^build"
      ]
    }
  }
}
`;

const DEFAULT_TURBO_JSON = `{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "build": {
      "dependsOn": [
        "^build"
      ],
      "inputs": [
        "$TURBO_DEFAULT$",
        ".env*",
        "$TURBO_ROOT$/.env*"
      ],
      "outputs": [
        "dist/**",
        ".next/**",
        "!.next/cache/**",
        "!.next/dev/**"
      ]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "typecheck": {
      "dependsOn": [
        "^typecheck"
      ]
    },
    "test": {
      "dependsOn": [
        "^build"
      ],
      "inputs": [
        "$TURBO_DEFAULT$",
        ".env*",
        "$TURBO_ROOT$/.env*"
      ]
    }
  }
}
`;

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

interface TaskJson {
  env?: string[];
  passThroughEnv?: string[];
  inputs?: string[];
  [field: string]: unknown;
}

interface TurboJson {
  envMode?: string;
  globalEnv?: string[];
  globalPassThroughEnv?: string[];
  tasks: Record<string, TaskJson>;
  [key: string]: unknown;
}

let dir: string;
let ctx: Ctx;

async function freshProject(): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-turborepo-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
}

beforeEach(freshProject);

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function turbo(): Promise<TurboJson> {
  return JSON.parse(await ctx.read(TURBO)) as TurboJson;
}

async function applyTurborepo(answers: Answers = {}): Promise<void> {
  await run(ctx, modulesByIds(["base", "turborepo"]), {
    answers: { turborepo: answers },
    skipApplied: true,
  });
}

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function reapplyTurborepo(answers: Answers): Promise<void> {
  await run(ctx, modulesByIds(["base", "turborepo"]), {
    answers: { turborepo: answers },
    skipApplied: true,
    forceIds: new Set(["turborepo"]),
    resolveModule,
  });
}

async function writeTurbo(config: object): Promise<void> {
  await ctx.write(TURBO, JSON.stringify(config), { overwrite: true });
}

async function revertModule(id: BuiltInModuleId): Promise<void> {
  const module = resolveModule(id);
  if (!module) throw new Error(`no ${id} module`);
  await revert(ctx, module, { resolveModule });
}

// The auth contribution reads auth's and client's recorded answers only.
function recordAuth(
  auth: Answers,
  client: Answers = { sameOriginApiProxy: false },
): void {
  recordModule(ctx.manifest, "client", "0.0.0", client);
  recordModule(ctx.manifest, "auth", "0.0.0", auth);
}

describe("turborepo defaults", () => {
  test("with no contributor, only .env inputs are new", async () => {
    await applyTurborepo();
    expect(await ctx.read(TURBO)).toBe(DEFAULT_TURBO_JSON);
  });

  test("envInputs=false writes exactly what 0.1.0 wrote", async () => {
    await applyTurborepo({ envInputs: false });
    expect(await ctx.read(TURBO)).toBe(PREVIOUS_TURBO_JSON);
  });

  test("taskEnv=false and envInputs=false with db and auth write exactly what 0.1.0 wrote", async () => {
    await run(ctx, modulesByIds(API), {});
    recordAuth({});
    await applyTurborepo({ taskEnv: false, envInputs: false });
    expect(await ctx.read(TURBO)).toBe(PREVIOUS_TURBO_JSON);
  });

  test("envInputTasks picks the tasks that get the .env inputs", async () => {
    await applyTurborepo({ envInputTasks: ["typecheck"] });
    const { tasks } = await turbo();
    expect(tasks.typecheck?.inputs).toContain("$TURBO_ROOT$/.env*");
    expect(tasks.build?.inputs).toBeUndefined();
    expect(tasks.test?.inputs).toBeUndefined();
  });

  test("envMode loose and globalPassThroughEnv are written after $schema", async () => {
    await applyTurborepo({
      envMode: "loose",
      globalPassThroughEnv: "CI,VERCEL_*",
    });
    const config = await turbo();
    expect(Object.keys(config)).toEqual([
      "$schema",
      "envMode",
      "globalPassThroughEnv",
      "tasks",
    ]);
    expect(config.envMode).toBe("loose");
    expect(config.globalPassThroughEnv).toEqual(["CI", "VERCEL_*"]);
  });

  test("the answers are validated", () => {
    expect(() =>
      parseAnswers(["turborepo.envMode=hashed"], [turborepoModule]),
    ).toThrow("takes one of strict, loose");
    expect(() =>
      parseAnswers(
        ["turborepo.globalPassThroughEnv=CI,1BAD"],
        [turborepoModule],
      ),
    ).toThrow("comma-separated list of variable names");
    expect(
      parseAnswers(
        ["turborepo.globalPassThroughEnv=!SECRET_*,*"],
        [turborepoModule],
      ),
    ).toEqual({ turborepo: { globalPassThroughEnv: "!SECRET_*,*" } });
  });

  test("envInputTasks takes turbo.json's own tasks only", async () => {
    expect(() =>
      parseAnswers(["turborepo.envInputTasks=build,lint"], [turborepoModule]),
    ).toThrow("unknown: lint");
    expect(
      parseAnswers(["turborepo.envInputTasks=test"], [turborepoModule]),
    ).toEqual({ turborepo: { envInputTasks: ["test"] } });
  });

  test("a recorded empty envInputTasks fails the apply", async () => {
    await expect(applyTurborepo({ envInputTasks: [] })).rejects.toThrow(
      "envInputTasks must be a non-empty list",
    );
  });

  test("a recorded invalid envMode fails the apply", async () => {
    await expect(applyTurborepo({ envMode: "hashed" })).rejects.toThrow(
      "envMode must be one of strict, loose",
    );
  });
});

describe("db passes DATABASE_URL through", () => {
  test("on the test task only, unhashed since it carries a password", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const { tasks } = await turbo();
    expect(tasks.test?.passThroughEnv).toEqual(["DATABASE_URL"]);
    expect(tasks.test?.env).toBeUndefined();
    expect(tasks.build?.passThroughEnv).toBeUndefined();
    expect(Object.keys(tasks.test ?? {})).toEqual([
      "dependsOn",
      "passThroughEnv",
      "inputs",
    ]);
  });

  test("turborepo applied before or after db writes the same file", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const together = await ctx.read(TURBO);
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    await applyTurborepo();
    await run(ctx, modulesByIds([...API, "turborepo"]), {
      skipApplied: true,
    });
    expect(await ctx.read(TURBO)).toBe(together);
  });

  test("removing db drops DATABASE_URL and keeps the project's own names", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const config = await turbo();
    config.tasks.test = {
      ...config.tasks.test,
      passThroughEnv: ["DATABASE_URL", "OWN"],
    };
    await writeTurbo(config);

    await revertModule("db");
    const { tasks } = await turbo();
    expect(tasks.test?.passThroughEnv).toEqual(["OWN"]);
  });
});

describe("db re-applied with new answers", () => {
  test("clearing appRole retires DATABASE_MIGRATION_URL", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {
      answers: { db: { appRole: "app_user" } },
    });
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "DATABASE_MIGRATION_URL",
    ]);

    await run(ctx, modulesByIds([...API, "turborepo"]), {
      answers: { db: { appRole: "" } },
      skipApplied: true,
      forceIds: new Set(["db"]),
      resolveModule,
    });
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
    ]);
  });
});

describe("auth declares its server variables", () => {
  test("all methods: URLs hashed, secrets passed through, nothing on build", async () => {
    recordAuth({});
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["BETTER_AUTH_URL", "GOOGLE_CLIENT_ID"]);
    expect(tasks.test?.passThroughEnv).toEqual([
      "BETTER_AUTH_SECRET",
      "GOOGLE_CLIENT_SECRET",
    ]);
    expect(tasks.build?.env).toBeUndefined();
  });

  test("without google, no GOOGLE_* names", async () => {
    recordAuth({ methods: ["password", "emailCode"] });
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["BETTER_AUTH_URL"]);
    expect(tasks.test?.passThroughEnv).toEqual(["BETTER_AUTH_SECRET"]);
  });

  test("with the same-origin proxy, WEB_APP_URL reaches build and test", async () => {
    recordAuth({ methods: ["password"] }, { sameOriginApiProxy: true });
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.build?.env).toEqual(["WEB_APP_URL"]);
    expect(tasks.test?.env).toEqual(["BETTER_AUTH_URL", "WEB_APP_URL"]);
  });

  test("names db and auth both declare on test are merged", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    recordAuth({ methods: ["password"] });
    await applyTurborepo();
    await turborepoModule.onSiblingApplied?.(ctx, {
      id: "auth",
      version: "0.0.0",
      answers: { methods: ["password"] },
    });
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["BETTER_AUTH_URL"]);
    expect(tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "BETTER_AUTH_SECRET",
    ]);
  });

  test("taskEnv=false on a re-apply drops every contributor's names and keeps the project's", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const config = await turbo();
    config.tasks.test = { ...config.tasks.test, env: ["OWN"] };
    await writeTurbo(config);

    await reapplyTurborepo({ taskEnv: false });
    const { tasks } = await turbo();
    expect(tasks.test?.passThroughEnv).toBeUndefined();
    expect(tasks.test?.env).toEqual(["OWN"]);
  });
});

describe("a project's own turbo.json", () => {
  const OWN = {
    $schema: "https://turborepo.dev/schema.json",
    ui: "tui",
    tasks: {
      lint: { dependsOn: ["^lint"] },
      build: {
        dependsOn: ["^build", "^db:generate"],
        env: ["STRIPE_KEY"],
        outputLogs: "new-only",
      },
    },
  };

  test("keeps every key and task anbase does not manage", async () => {
    await ctx.write(TURBO, JSON.stringify(OWN));
    recordAuth({ methods: ["password"] }, { sameOriginApiProxy: true });
    await applyTurborepo({ envMode: "loose" });
    const config = await turbo();
    expect(Object.keys(config)).toEqual(["$schema", "envMode", "ui", "tasks"]);
    expect(Object.keys(config.tasks)).toEqual(["lint", "build"]);
    expect(config.tasks.lint).toEqual({ dependsOn: ["^lint"] });
    expect(config.tasks.build).toEqual({
      dependsOn: ["^build", "^db:generate"],
      env: ["WEB_APP_URL", "STRIPE_KEY"],
      inputs: ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env*"],
      outputLogs: "new-only",
    });
    expect(Object.keys(config.tasks.build ?? {})).toEqual([
      "dependsOn",
      "env",
      "inputs",
      "outputLogs",
    ]);
  });

  test("with taskEnv and envInputs off, an existing file stays byte for byte", async () => {
    const own = `{\n\t"tasks": {\n\t\t"test": { "dependsOn": [] }\n\t}\n}\n`;
    await run(ctx, modulesByIds(API), {});
    recordAuth({});
    await ctx.write(TURBO, own);
    await applyTurborepo({ taskEnv: false, envInputs: false });
    await revertModule("db");
    await run(ctx, modulesByIds(API), { skipApplied: true });
    expect(await ctx.read(TURBO)).toBe(own);
  });

  test("a merge adds no task, no base key and no $schema", async () => {
    await writeTurbo({ tasks: { test: {} } });
    const warn = spyOn(ctx.log, "warn");
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const config = await turbo();
    expect(config).toEqual({
      tasks: {
        test: {
          passThroughEnv: ["DATABASE_URL"],
          inputs: ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env*"],
        },
      },
    });
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "turborepo: turbo.json has no tasks.build, so anbase did not declare its variables or .env* inputs there; add the task and re-apply to get them.",
    );
  });

  test("a key or task the project deleted stays deleted", async () => {
    await applyTurborepo();
    const config = await turbo();
    const { dev: _dev, ...tasks } = config.tasks;
    const { outputs: _outputs, ...build } = tasks.build ?? {};
    await writeTurbo({ tasks: { ...tasks, build } });

    await reapplyTurborepo({ envMode: "loose" });
    const after = await turbo();
    expect(after.envMode).toBe("loose");
    expect(after.$schema).toBeUndefined();
    expect(Object.keys(after.tasks)).toEqual(["build", "typecheck", "test"]);
    expect(after.tasks.build?.outputs).toBeUndefined();
  });

  test("a hand-set envMode and $schema stay while the answer is the default", async () => {
    const own = {
      $schema: "./node_modules/turbo/schema.json",
      envMode: "loose",
      tasks: {},
    };
    await writeTurbo(own);
    await applyTurborepo();
    const config = await turbo();
    expect(config.envMode).toBe("loose");
    expect(config.$schema).toBe(own.$schema);
  });

  test("a non-default envMode answer is written over the project's", async () => {
    await writeTurbo({ envMode: "strict", tasks: {} });
    await applyTurborepo({ envMode: "loose" });
    expect((await turbo()).envMode).toBe("loose");
  });

  test("an envMode anbase wrote goes when the answer returns to the default", async () => {
    await applyTurborepo({ envMode: "loose" });
    await reapplyTurborepo({ envMode: "strict" });
    expect((await turbo()).envMode).toBeUndefined();
  });

  test("a name dropped from globalPassThroughEnv leaves the file; the project's stay", async () => {
    await applyTurborepo({ globalPassThroughEnv: "CI,FOO" });
    const config = await turbo();
    config.globalPassThroughEnv = [
      ...(config.globalPassThroughEnv ?? []),
      "OWN",
    ];
    await writeTurbo(config);

    await reapplyTurborepo({ globalPassThroughEnv: "CI" });
    expect((await turbo()).globalPassThroughEnv).toEqual(["CI", "OWN"]);
  });

  test("envInputs=false on a re-apply drops anbase's inputs", async () => {
    await applyTurborepo();
    await reapplyTurborepo({ envInputs: false });
    expect(await ctx.read(TURBO)).toBe(PREVIOUS_TURBO_JSON);
  });

  test("envInputs=false keeps the project's own inputs and $TURBO_DEFAULT$ with them", async () => {
    await applyTurborepo();
    const config = await turbo();
    config.tasks.build = {
      ...config.tasks.build,
      inputs: [...(config.tasks.build?.inputs ?? []), "assets/**"],
    };
    await writeTurbo(config);

    await reapplyTurborepo({ envInputs: false });
    const { tasks } = await turbo();
    expect(tasks.build?.inputs).toEqual(["$TURBO_DEFAULT$", "assets/**"]);
    expect(tasks.test?.inputs).toBeUndefined();
  });

  test("inputs narrowed without $TURBO_DEFAULT$ are left alone, with a warning", async () => {
    await writeTurbo({
      tasks: { build: {}, test: { inputs: ["src/**", "tests/**"] } },
    });
    const warn = spyOn(ctx.log, "warn");
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.test?.inputs).toEqual(["src/**", "tests/**"]);
    expect(tasks.build?.inputs).toContain("$TURBO_ROOT$/.env*");
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "turborepo: tasks.test.inputs in turbo.json leaves out $TURBO_DEFAULT$, so anbase did not add its .env* inputs; add them to that list if the task reads .env.",
    );
  });

  test("a file that is not plain JSON is left alone", async () => {
    const commented = `// ours\n${JSON.stringify(OWN)}`;
    await ctx.write(TURBO, commented);
    await applyTurborepo();
    expect(await ctx.read(TURBO)).toBe(commented);
  });
});

describe("modules declare their variables through taskEnv", () => {
  test("turborepo observes exactly the modules that declare taskEnv", () => {
    const declaring = listBuiltInModules()
      .filter((m) => "taskEnv" in m && m.taskEnv !== undefined)
      .map((m) => m.id);
    expect([...(turborepoModule.observes ?? [])]).toEqual(declaring);
    expect(declaring).toEqual([
      "db",
      "auth",
      "storage",
      "stripe",
      "polar",
      "audit",
    ]);
  });

  test("audit's cursor key reaches test, unhashed", async () => {
    recordModule(ctx.manifest, "audit", "0.0.0", {});
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.test?.passThroughEnv).toEqual(["AUDIT_CURSOR_KEY"]);
    expect(tasks.build?.passThroughEnv).toBeUndefined();
  });

  test("audit's cursorKeyEnv answer names the variable", async () => {
    recordModule(ctx.manifest, "audit", "0.0.0", {
      cursorKeyEnv: "LOG_CURSOR_KEY",
    });
    await applyTurborepo();
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "LOG_CURSOR_KEY",
    ]);
  });

  test("turborepo applied before or after audit writes the same file", async () => {
    await run(ctx, modulesByIds([...API, "audit", "turborepo"]), {});
    const together = await ctx.read(TURBO);
    expect(JSON.parse(together).tasks.test.passThroughEnv).toEqual([
      "DATABASE_URL",
      "AUDIT_CURSOR_KEY",
    ]);
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    await run(ctx, modulesByIds([...API, "audit"]), {
      skipApplied: true,
      resolveModule,
    });
    expect(await ctx.read(TURBO)).toBe(together);
  });

  test("removing audit drops its key", async () => {
    await run(ctx, modulesByIds([...API, "audit", "turborepo"]), {});
    await revertModule("audit");
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
    ]);
  });

  test("storage declares its required settings, credentials unhashed", async () => {
    recordModule(ctx.manifest, "storage", "0.0.0", {});
    await applyTurborepo();
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["S3_BUCKET", "S3_ENDPOINT"]);
    expect(tasks.test?.passThroughEnv).toEqual([
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
    ]);
  });

  test("stripe and polar declare their secrets", async () => {
    recordModule(ctx.manifest, "stripe", "0.0.0", {});
    await applyTurborepo();
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
    ]);
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    recordModule(ctx.manifest, "polar", "0.0.0", {});
    await applyTurborepo();
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "POLAR_ACCESS_TOKEN",
      "POLAR_WEBHOOK_SECRET",
    ]);
  });
});

describe("the project's own variables", () => {
  const PROJECT = {
    globalEnv: "APP_REGION",
    env: "test:PAGE_CURSOR_KEY,build:HOST_MINI_APPS,test:HOST_MINI_APPS",
    passThroughEnv: "test:PAYMENT_API_KEY",
  };

  test("are written next to the modules' names", async () => {
    await run(ctx, modulesByIds([...API, "audit", "turborepo"]), {
      answers: { turborepo: PROJECT },
    });
    const config = await turbo();
    expect(Object.keys(config)).toEqual(["$schema", "globalEnv", "tasks"]);
    expect(config.globalEnv).toEqual(["APP_REGION"]);
    expect(config.tasks.build?.env).toEqual(["HOST_MINI_APPS"]);
    expect(config.tasks.test?.env).toEqual([
      "PAGE_CURSOR_KEY",
      "HOST_MINI_APPS",
    ]);
    expect(config.tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "AUDIT_CURSOR_KEY",
      "PAYMENT_API_KEY",
    ]);
  });

  test("stay with taskEnv=false, which drops only the modules' names", async () => {
    await run(ctx, modulesByIds([...API, "audit", "turborepo"]), {
      answers: { turborepo: { ...PROJECT, taskEnv: false } },
    });
    const { tasks } = await turbo();
    expect(tasks.test?.passThroughEnv).toEqual(["PAYMENT_API_KEY"]);
    expect(tasks.test?.env).toEqual(["PAGE_CURSOR_KEY", "HOST_MINI_APPS"]);
  });

  test("stay when a module is applied or removed later", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {
      answers: { turborepo: PROJECT },
    });
    await run(ctx, modulesByIds([...API, "audit"]), {
      skipApplied: true,
      resolveModule,
    });
    await revertModule("audit");
    await revertModule("db");
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["PAGE_CURSOR_KEY", "HOST_MINI_APPS"]);
    expect(tasks.test?.passThroughEnv).toEqual(["PAYMENT_API_KEY"]);
  });

  test("a name dropped from an answer leaves the file; hand-added names stay", async () => {
    await applyTurborepo(PROJECT);
    const config = await turbo();
    config.globalEnv = [...(config.globalEnv ?? []), "OWN_GLOBAL"];
    config.tasks.test = {
      ...config.tasks.test,
      env: [...(config.tasks.test?.env ?? []), "OWN"],
    };
    await writeTurbo(config);

    await reapplyTurborepo({
      globalEnv: "",
      env: "test:PAGE_CURSOR_KEY",
      passThroughEnv: "",
    });
    const after = await turbo();
    expect(after.globalEnv).toEqual(["OWN_GLOBAL"]);
    expect(after.tasks.build?.env).toBeUndefined();
    expect(after.tasks.test?.env).toEqual(["PAGE_CURSOR_KEY", "OWN"]);
    expect(after.tasks.test?.passThroughEnv).toBeUndefined();
  });

  test("the answers are validated", () => {
    expect(() =>
      parseAnswers(["turborepo.env=PAGE_CURSOR_KEY"], [turborepoModule]),
    ).toThrow("<task>:<name> entries");
    expect(
      parseAnswers(
        ["turborepo.env=lint:A,web#build:B,//#check:C"],
        [turborepoModule],
      ),
    ).toEqual({ turborepo: { env: "lint:A,web#build:B,//#check:C" } });
    expect(() =>
      parseAnswers(["turborepo.globalEnv=1BAD"], [turborepoModule]),
    ).toThrow("comma-separated list of variable names");
    expect(
      parseAnswers(
        ["turborepo.passThroughEnv=test:!SECRET_*,dev:API_*"],
        [turborepoModule],
      ),
    ).toEqual({ turborepo: { passThroughEnv: "test:!SECRET_*,dev:API_*" } });
  });

  test("a recorded invalid entry fails the apply", async () => {
    await expect(applyTurborepo({ env: "PAGE_CURSOR_KEY" })).rejects.toThrow(
      "turborepo: env must be a comma-separated list of <task>:<name> entries",
    );
  });
});

describe("merge order and overrides", () => {
  test("turborepo, audit and storage in any apply order write the same file", async () => {
    await run(ctx, modulesByIds([...API, "audit", "storage", "turborepo"]), {});
    const together = await ctx.read(TURBO);
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    await run(ctx, modulesByIds([...API, "audit"]), {
      skipApplied: true,
      resolveModule,
    });
    await run(ctx, modulesByIds([...API, "storage"]), {
      skipApplied: true,
      resolveModule,
    });
    expect(await ctx.read(TURBO)).toBe(together);
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
      "AUDIT_CURSOR_KEY",
    ]);
  });

  test("names the project added stay after anbase's, in their own order", async () => {
    await run(ctx, modulesByIds([...API, "turborepo"]), {});
    const config = await turbo();
    config.tasks.test = {
      ...config.tasks.test,
      passThroughEnv: ["OWN_B", "DATABASE_URL", "OWN_A"],
    };
    await writeTurbo(config);
    await run(ctx, modulesByIds([...API, "audit"]), {
      skipApplied: true,
      resolveModule,
    });
    expect((await turbo()).tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "AUDIT_CURSOR_KEY",
      "OWN_B",
      "OWN_A",
    ]);
  });

  test("omitEnv leaves module names out, by name or prefix", async () => {
    recordModule(ctx.manifest, "storage", "0.0.0", {});
    await applyTurborepo({ omitEnv: "S3_BUCKET,S3_SECRET*" });
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["S3_ENDPOINT"]);
    expect(tasks.test?.passThroughEnv).toEqual(["S3_ACCESS_KEY_ID"]);
  });

  test("credentialEnv moves module names to passThroughEnv", async () => {
    recordModule(ctx.manifest, "storage", "0.0.0", {});
    await applyTurborepo({ credentialEnv: "S3_ENDPOINT" });
    const { tasks } = await turbo();
    expect(tasks.test?.env).toEqual(["S3_BUCKET"]);
    expect(tasks.test?.passThroughEnv).toEqual([
      "S3_ENDPOINT",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
    ]);
  });

  test("the override answers take names and prefixes only", () => {
    expect(() =>
      parseAnswers(["turborepo.omitEnv=!S3_BUCKET"], [turborepoModule]),
    ).toThrow("each optionally ending in * to match a prefix");
  });

  test("a name in both project lists is refused", async () => {
    await expect(
      applyTurborepo({ env: "test:KEY", passThroughEnv: "test:KEY" }),
    ).rejects.toThrow("test:KEY is in both env and passThroughEnv");
  });

  test("a module credential named in the project's env is refused", async () => {
    recordModule(ctx.manifest, "audit", "0.0.0", {});
    await expect(
      applyTurborepo({ env: "test:AUDIT_CURSOR_KEY" }),
    ).rejects.toThrow(
      "env entry AUDIT_CURSOR_KEY hashes AUDIT_CURSOR_KEY, which a module declares as a credential",
    );
  });

  test("a project entry reaches a task of the project's own turbo.json", async () => {
    await writeTurbo({ tasks: { lint: { dependsOn: ["^lint"] } } });
    await applyTurborepo({ env: "lint:LINT_LEVEL" });
    expect((await turbo()).tasks.lint).toEqual({
      dependsOn: ["^lint"],
      env: ["LINT_LEVEL"],
    });
  });

  test("a fresh file never gains a task only a project entry names", async () => {
    const warn = spyOn(ctx.log, "warn");
    await applyTurborepo({ env: "lint:LINT_LEVEL" });
    expect(Object.keys((await turbo()).tasks)).toEqual([
      "build",
      "dev",
      "typecheck",
      "test",
    ]);
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "turborepo: turbo.json has no tasks.lint, so anbase did not declare its variables or .env* inputs there; add the task and re-apply to get them.",
    );
  });
});

describe("a registered module declares taskEnv", () => {
  const extra: Module = {
    id: "extra",
    name: "extra",
    description: "x",
    category: "devops",
    version: "0.0.1",
    apply: async () => {},
    revert: async () => {},
    taskEnv: () => [{ name: "EXTRA_KEY", tasks: ["test"], credential: true }],
  };
  const withExtra = withTaskEnvSources([...listBuiltInModules(), extra]);
  const resolveWithExtra = (id: string) => withExtra.find((m) => m.id === id);
  const turborepoWithExtra = resolveWithExtra("turborepo");

  async function applyWith(ids: readonly string[]): Promise<void> {
    const modules = ids.map((id) => resolveWithExtra(id));
    await run(
      ctx,
      modules.filter((m): m is Module => m !== undefined),
      { skipApplied: true, resolveModule: resolveWithExtra },
    );
  }

  test("turborepo observes it", () => {
    expect(turborepoWithExtra?.observes).toContain("extra");
  });

  test("its names follow it in either apply order", async () => {
    await applyWith(["base", "extra", "turborepo"]);
    const together = await ctx.read(TURBO);
    expect(JSON.parse(together).tasks.test.passThroughEnv).toEqual([
      "EXTRA_KEY",
    ]);
    rmSync(dir, { recursive: true, force: true });
    await freshProject();

    await applyWith(["base", "turborepo"]);
    await applyWith(["extra"]);
    expect(await ctx.read(TURBO)).toBe(together);

    await revert(ctx, extra, { resolveModule: resolveWithExtra });
    expect((await turbo()).tasks.test?.passThroughEnv).toBeUndefined();
  });
});

describe("prototype keys and credentials", () => {
  test("an Object.prototype name is refused as a task", async () => {
    for (const task of ["constructor", "__proto__", "toString", "valueOf"]) {
      expect(() =>
        parseAnswers([`turborepo.env=${task}:FOO`], [turborepoModule]),
      ).toThrow("<task>:<name> entries");
    }
    await expect(applyTurborepo({ env: "constructor:FOO" })).rejects.toThrow(
      "turborepo: env must be a comma-separated list",
    );
  });

  test("a task named __proto__ in the project's file is kept", async () => {
    const own = `{"tasks":{"__proto__":{"dependsOn":["x"]},"test":{}}}`;
    await ctx.write(TURBO, own);
    await applyTurborepo();
    const text = await ctx.read(TURBO);
    const parsed: unknown = JSON.parse(text);
    expect(text).toContain('"__proto__"');
    expect(
      Object.keys((parsed as { tasks: Record<string, unknown> }).tasks),
    ).toEqual(["__proto__", "test"]);
  });

  test("a module's hashed name the project passes through is not also hashed", async () => {
    recordAuth({ methods: ["password"] });
    await applyTurborepo({ passThroughEnv: "test:BETTER_AUTH_URL" });
    const { tasks } = await turbo();
    expect(tasks.test?.env).toBeUndefined();
    expect(tasks.test?.passThroughEnv).toEqual([
      "BETTER_AUTH_SECRET",
      "BETTER_AUTH_URL",
    ]);
  });

  test("globalEnv naming a module credential is refused", async () => {
    recordModule(ctx.manifest, "db", "0.0.0", {});
    await expect(applyTurborepo({ globalEnv: "DATABASE_URL" })).rejects.toThrow(
      "globalEnv entry DATABASE_URL hashes DATABASE_URL, which a module declares as a credential",
    );
  });

  test("an env wildcard matching a module credential is refused", async () => {
    recordModule(ctx.manifest, "db", "0.0.0", {});
    await expect(applyTurborepo({ env: "test:DATABASE_*" })).rejects.toThrow(
      "env entry DATABASE_* hashes DATABASE_URL",
    );
  });

  test("a name two modules declare with different flags is passed through only", async () => {
    const declares = (id: string, credential: boolean): Module => ({
      id,
      name: id,
      description: "x",
      category: "devops",
      version: "0.0.1",
      apply: async () => {},
      taskEnv: () => [{ name: "SHARED_KEY", tasks: ["test"], credential }],
    });
    const modules = withTaskEnvSources([
      ...listBuiltInModules(),
      declares("hashes", false),
      declares("passes", true),
    ]);
    recordModule(ctx.manifest, "hashes", "0.0.1", {});
    recordModule(ctx.manifest, "passes", "0.0.1", {});
    const turborepo = modules.find((m) => m.id === "turborepo");
    if (!turborepo) throw new Error("no turborepo");
    await turborepo.apply(ctx, {});
    const { tasks } = await turbo();
    expect(tasks.test?.env).toBeUndefined();
    expect(tasks.test?.passThroughEnv).toEqual(["SHARED_KEY"]);
  });

  test("a registered module's malformed declaration names the module", async () => {
    const broken: Module = {
      id: "broken",
      name: "broken",
      description: "x",
      category: "devops",
      version: "0.0.1",
      apply: async () => {},
      taskEnv: () => [{ name: "BAD NAME", tasks: ["test"], credential: true }],
    };
    const modules = withTaskEnvSources([...listBuiltInModules(), broken]);
    recordModule(ctx.manifest, "broken", "0.0.1", {});
    const turborepo = modules.find((m) => m.id === "turborepo");
    if (!turborepo) throw new Error("no turborepo");
    await expect(turborepo.apply(ctx, {})).rejects.toThrow(
      'broken: taskEnv declared {"name":"BAD NAME"',
    );
  });
});

describe("upgrade renders turbo.json", () => {
  const OK = { stdout: "", stderr: "", exitCode: 0 };

  async function initOnDisk(
    ids: readonly BuiltInModuleId[],
    answers?: Record<string, Answers>,
  ): Promise<void> {
    const disk = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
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
    await run(disk, modulesByIds(ids), { answers });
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

  test("a fresh project renders unchanged", async () => {
    await initOnDisk([...API, "turborepo"]);
    const turboFile = (await plan()).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("unchanged");
  });

  test("a 0.1.0 turbo.json still as generated fast-forwards to the env declarations", async () => {
    await initOnDisk([...API, "turborepo"]);
    writeFileSync(join(dir, TURBO), PREVIOUS_TURBO_JSON);
    writeFileSync(join(dir, ".anbase/base", TURBO), PREVIOUS_TURBO_JSON);
    const turboFile = (await plan()).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("fast-forward");
    const rendered = JSON.parse(turboFile?.write ?? "{}") as TurboJson;
    expect(rendered.tasks.test?.passThroughEnv).toEqual(["DATABASE_URL"]);
    expect(rendered.tasks.build?.inputs).toContain("$TURBO_ROOT$/.env*");
  });

  test("--answer turborepo.envMode=loose fast-forwards the file", async () => {
    await initOnDisk([...API, "turborepo"]);
    const turboFile = (
      await plan({ turborepo: { envMode: "loose" } })
    ).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("fast-forward");
    expect(JSON.parse(turboFile?.write ?? "{}").envMode).toBe("loose");
  });
  test("the project's own variables survive an upgrade", async () => {
    await initOnDisk([...API, "turborepo"], {
      turborepo: { env: "test:PAGE_CURSOR_KEY" },
    });
    const turboFile = (await plan()).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("unchanged");
    const local = JSON.parse(readFileSync(join(dir, TURBO), "utf8"));
    expect(local.tasks.test.env).toEqual(["PAGE_CURSOR_KEY"]);
  });

  test("--answer turborepo.env adds a name without repeating the modules'", async () => {
    await initOnDisk([...API, "stripe", "turborepo"]);
    const turboFile = (
      await plan({ turborepo: { env: "test:PAGE_CURSOR_KEY" } })
    ).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("fast-forward");
    const rendered = JSON.parse(turboFile?.write ?? "{}") as TurboJson;
    expect(rendered.tasks.test?.env).toEqual(["PAGE_CURSOR_KEY"]);
    expect(rendered.tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
    ]);
  });

  test("a project with stripe from an older CLI gains its secrets", async () => {
    await initOnDisk([...API, "stripe", "turborepo"]);
    const before = JSON.parse(readFileSync(join(dir, TURBO), "utf8"));
    before.tasks.test.passThroughEnv = ["DATABASE_URL"];
    const old = `${JSON.stringify(before, null, 2)}\n`;
    writeFileSync(join(dir, TURBO), old);
    writeFileSync(join(dir, ".anbase/base", TURBO), old);
    const turboFile = (await plan()).files.find((f) => f.path === TURBO);
    expect(turboFile?.status).toBe("fast-forward");
    const rendered = JSON.parse(turboFile?.write ?? "{}") as TurboJson;
    expect(rendered.tasks.test?.passThroughEnv).toEqual([
      "DATABASE_URL",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
    ]);
  });
});
