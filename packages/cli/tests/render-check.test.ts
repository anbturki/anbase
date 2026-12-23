import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  type Answers,
  createCtx,
  createLogger,
  MANIFEST_PATH,
  type Module,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../src/answers";
import { AnswerError, withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
import { removeCommand } from "../src/commands/remove";
import {
  CONFIG_FILE,
  listBuiltInModules,
  withTaskEnvSources,
} from "../src/discovery";
import { outcomeExit } from "../src/results/command-io";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const offline: UpgradeExec = async () => OK;

const API = ["base", "anbase", "shared", "db", "backend"];

let dir: string;
let stdout: ReturnType<typeof spyOn<NodeJS.WriteStream, "write">>;
let stderr: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-turbo-plan-"));
  stdout = spyOn(process.stdout, "write").mockImplementation(() => true);
  stderr = spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  stdout.mockRestore();
  stderr.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

function printed(): string {
  const out = stdout.mock.calls.map((call) => String(call[0]));
  const err = stderr.mock.calls.map((call) => call.map(String).join(" "));
  return [...out, ...err].join("\n");
}

function tree(): Record<string, string> {
  const files: Record<string, string> = {};
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = readFileSync(path, "utf8");
  }
  return files;
}

async function init(
  modules: readonly Module[],
  ids: readonly string[],
  answers: Record<string, Answers>,
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: offline,
  });
  const picked = ids.map((id) => {
    const found = modules.find((m) => m.id === id);
    if (!found) throw new Error(`no ${id} module`);
    return found;
  });
  await run(ctx, picked, { answers });
}

/** `init` with every module's declared defaults recorded, as `anbase init` records them. */
async function initWithDefaults(
  ids: readonly string[],
  answers: Record<string, Answers>,
): Promise<void> {
  const modules = listBuiltInModules();
  const picked = modules.filter((m) => ids.includes(m.id));
  await init(modules, ids, withDefaultAnswers(picked, answers));
}

function editManifest(
  edit: (modules: Record<string, { answers?: Answers }>) => void,
): void {
  const path = join(dir, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  edit(manifest.modules);
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

function add(
  moduleId: string,
  modules: readonly Module[],
  answers: string[] = [],
) {
  return addCommand({
    moduleId,
    yes: true,
    force: false,
    cwd: dir,
    answers,
    modules,
    exec: offline,
  }).then(outcomeExit);
}

const vault: Module = {
  id: "vault",
  name: "vault",
  description: "A module whose generated code reads a secret.",
  category: "backend",
  version: "0.0.1",
  requires: ["base"],
  async apply(ctx) {
    await ctx.write("vault.txt", "x\n");
  },
  async revert(ctx) {
    await ctx.deleteFile("vault.txt");
  },
  taskEnv: () => [{ name: "SECRET_KEY", tasks: ["test"], credential: true }],
};

describe("add refuses what turborepo would refuse, before writing", () => {
  test("add db with turborepo.globalEnv hashing DATABASE_URL", async () => {
    const modules = listBuiltInModules();
    await init(modules, ["base", "anbase", "shared", "turborepo"], {
      turborepo: { globalEnv: "DATABASE*" },
    });
    const before = tree();

    expect(await add("db", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain(
      "turborepo: globalEnv entry DATABASE* hashes DATABASE_URL, which a module declares as a credential",
    );
    expect(printed()).toContain("Nothing was applied.");
  });

  test("add turborepo with a task env entry hashing a recorded module's credential", async () => {
    const modules = listBuiltInModules();
    await init(modules, API, {});
    const before = tree();

    expect(
      await add("turborepo", modules, ["turborepo.env=test:DATABASE_*"]),
    ).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("env entry DATABASE_* hashes DATABASE_URL");
  });

  test("a third-party taskEnv module's credential", async () => {
    const modules = withTaskEnvSources([...listBuiltInModules(), vault]);
    await init(modules, ["base", "turborepo"], {
      turborepo: { globalEnv: "SECRET*" },
    });
    const before = tree();

    expect(await add("vault", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("hashes SECRET_KEY");
  });

  test("the same add passes once the pattern leaves the credential out", async () => {
    const modules = withTaskEnvSources([...listBuiltInModules(), vault]);
    await init(modules, ["base", "turborepo"], {
      turborepo: { globalEnv: "PUBLIC*" },
    });
    expect(await add("vault", modules)).toBe(0);
    expect(tree()["vault.txt"]).toBe("x\n");
  });
});

describe("remove refuses a bad answer turborepo's hook would read", () => {
  test("a recorded db answer, while removing another taskEnv module", async () => {
    const modules = listBuiltInModules();
    await init(modules, [...API, "stripe", "turborepo"], {});
    editManifest((recorded) => {
      const db = recorded.db;
      if (!db) throw new Error("db not recorded");
      db.answers = { ...db.answers, migrationUrlEnv: "not-a-name" };
    });
    const before = tree();

    expect(
      await removeCommand({ moduleId: "stripe", yes: true, cwd: dir }),
    ).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("recorded answer db.migrationUrlEnv");
    expect(printed()).toContain("Nothing was changed.");
  });

  test("a recorded turborepo answer that hashes the removed module's credential", async () => {
    const modules = listBuiltInModules();
    await init(modules, [...API, "stripe", "turborepo"], {});
    editManifest((recorded) => {
      const turbo = recorded.turborepo;
      if (!turbo) throw new Error("turborepo not recorded");
      turbo.answers = { ...turbo.answers, globalEnv: "STRIPE*" };
    });
    const before = tree();

    expect(
      await removeCommand({ moduleId: "stripe", yes: true, cwd: dir }),
    ).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("globalEnv entry STRIPE* hashes STRIPE_");
  });
});

const watcher: Module = {
  id: "watcher",
  name: "watcher",
  description: "An observer whose hooks fail.",
  category: "devops",
  version: "0.0.1",
  requires: ["base"],
  observes: ["vault"],
  async apply() {},
  async onSiblingApplied() {
    throw new Error("watcher broke");
  },
  async onSiblingReverted() {
    throw new Error("watcher broke");
  },
};

describe("a failing sibling hook exits 1 with its message", () => {
  test("add", async () => {
    const modules = withTaskEnvSources([
      ...listBuiltInModules(),
      vault,
      watcher,
    ]);
    await init(modules, ["base", "watcher"], {});

    expect(await add("vault", modules)).toBe(1);

    expect(printed()).toContain(
      'Module "watcher" failed in onSiblingApplied for sibling "vault": watcher broke',
    );
    expect(printed()).toContain("anbase add watcher --force");
  });

  test("remove", async () => {
    writeFileSync(
      join(dir, "watched.ts"),
      `export const vault = {
  id: "vault", name: "vault", description: "d", category: "backend", version: "0.0.1",
  requires: ["base"],
  async apply(ctx) { await ctx.write("vault.txt", "x\\n"); },
  async revert(ctx) { await ctx.deleteFile("vault.txt"); },
};
export const watcher = {
  id: "watcher", name: "watcher", description: "d", category: "devops", version: "0.0.1",
  requires: ["base"], observes: ["vault"],
  async apply() {},
  async onSiblingReverted() { throw new Error("watcher broke"); },
};
`,
    );
    writeFileSync(
      join(dir, CONFIG_FILE),
      `import { vault, watcher } from "./watched";\nexport default { modules: [vault, watcher] };\n`,
    );
    const modules = withTaskEnvSources([...listBuiltInModules(), vault]);
    await init(modules, ["base", "vault"], {});
    editManifest((recorded) => {
      recorded.watcher = { ...recorded.vault, answers: {} };
    });

    expect(
      await removeCommand({ moduleId: "vault", yes: true, cwd: dir }),
    ).toBe(1);

    expect(printed()).toContain(
      'Module "watcher" failed in onSiblingReverted for sibling "vault": watcher broke',
    );
    expect(printed()).toContain("Manifest left unchanged");
  });
});

describe("an observer's render is checked before anything is written", () => {
  const WORKERS = { environments: "stg,prd" };

  function force(moduleId: string, answers: string[]) {
    return addCommand({
      moduleId,
      yes: true,
      force: true,
      cwd: dir,
      answers,
      modules: listBuiltInModules(),
      exec: offline,
    }).then(outcomeExit);
  }

  test("dropping an environment github-actions deploys, with terraform present", async () => {
    await initWithDefaults(
      [...API, "backend-workers", "terraform", "github-actions"],
      {
        "backend-workers": WORKERS,
        terraform: WORKERS,
        "github-actions": { deployEnvironments: "stg,prd" },
      },
    );
    const before = tree();

    expect(
      await force("backend-workers", ["backend-workers.environments=stg"]),
    ).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain(
      "github-actions: deployEnvironments lists prd, which is not one of backend-workers.environments (stg)",
    );
    expect(printed()).toContain("Nothing was applied.");
  });

  test("a recorded terraform answer only github-actions refuses", async () => {
    await initWithDefaults(
      [...API, "backend-workers", "terraform", "github-actions"],
      {
        "backend-workers": WORKERS,
        terraform: WORKERS,
      },
    );
    editManifest((recorded) => {
      const terraform = recorded.terraform;
      if (!terraform) throw new Error("terraform not recorded");
      terraform.answers = { ...terraform.answers, terraformVersion: ">= 99.0" };
    });
    const before = tree();

    expect(await force("backend-workers", [])).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain(
      "which terraform.terraformVersion (>= 99.0) does not allow",
    );
  });

  test("an unknown recorded terraform key is ignored by github-actions too", async () => {
    await initWithDefaults(
      [...API, "backend-workers", "terraform", "github-actions"],
      {
        "backend-workers": WORKERS,
        terraform: WORKERS,
      },
    );
    editManifest((recorded) => {
      const terraform = recorded.terraform;
      if (!terraform) throw new Error("terraform not recorded");
      terraform.answers = { ...terraform.answers, legacyKnob: "x" };
    });

    expect(
      await force("backend-workers", [
        "backend-workers.environments=stg,prd,qa",
      ]),
    ).toBe(0);

    expect(tree()[".github/workflows/deploy.yml"]).toContain("deploy-qa");
  });

  test("remove turborepo while github-actions checks its scripts", async () => {
    await initWithDefaults(["base", "biome", "turborepo", "github-actions"], {
      "github-actions": { checks: "lint,typecheck,test,build" },
    });
    const before = tree();

    expect(
      await removeCommand({ moduleId: "turborepo", yes: true, cwd: dir }),
    ).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain(
      "github-actions: checks lists typecheck, test, build, which no applied module adds",
    );
    expect(printed()).toContain("Nothing was changed.");
  });

  test("a third-party observer declaring checkRender is checked the same way", async () => {
    const guard: AnswerableModule = {
      id: "guard",
      name: "guard",
      description: "An observer that cannot render with vault.",
      category: "devops",
      version: "0.0.1",
      requires: ["base"],
      observes: ["vault"],
      async apply() {},
      async onSiblingApplied(ctx) {
        await ctx.write("guard.txt", "partial\n");
      },
      checkRender({ after }) {
        if (after.manifest.modules.vault !== undefined) {
          throw new AnswerError("guard.mode cannot render with vault.");
        }
      },
    };
    const modules = withTaskEnvSources([...listBuiltInModules(), vault, guard]);
    await init(modules, ["base", "guard"], {});
    const before = tree();

    expect(await add("vault", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("guard.mode cannot render with vault.");
  });
});

describe("a hook that fails on an answer names how to change it", () => {
  test("add", async () => {
    const strict: Module = {
      ...watcher,
      id: "strict",
      async onSiblingApplied() {
        throw new AnswerError("strict: mode cannot wire vault.");
      },
    };
    const modules = withTaskEnvSources([
      ...listBuiltInModules(),
      vault,
      strict,
    ]);
    await init(modules, ["base", "strict"], {});

    expect(await add("vault", modules)).toBe(1);

    expect(printed()).toContain(
      "anbase add strict --force --answer strict.<key>=<value>",
    );
  });
});

describe("checkRender runs in every step of the run, async included", () => {
  test("an async check that rejects stops the add before anything is written", async () => {
    const lazy: AnswerableModule = {
      id: "lazy",
      name: "lazy",
      description: "An observer whose check is async.",
      category: "devops",
      version: "0.0.1",
      requires: ["base"],
      observes: ["vault"],
      async apply() {},
      async onSiblingApplied(ctx) {
        await ctx.write("lazy.txt", "partial\n");
        throw new Error("lazy broke");
      },
      async checkRender({ after }) {
        await Promise.resolve();
        if (after.manifest.modules.vault !== undefined) {
          throw new Error("cannot render with vault");
        }
      },
    };
    const modules = withTaskEnvSources([...listBuiltInModules(), vault, lazy]);
    await init(modules, ["base", "lazy"], {});
    const before = tree();

    expect(await add("vault", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("lazy: cannot render with vault");
    expect(printed()).toContain("Nothing was applied.");
  });

  test("a state only reached partway through a multi-module add is checked", async () => {
    const first: Module = {
      id: "first",
      name: "first",
      description: "Applied first in the closure.",
      category: "devops",
      version: "0.0.1",
      requires: ["base"],
      async apply(ctx) {
        await ctx.write("first.txt", "x\n");
      },
    };
    const second: Module = {
      id: "second",
      name: "second",
      description: "Requires first.",
      category: "devops",
      version: "0.0.1",
      requires: ["first"],
      async apply(ctx) {
        await ctx.write("second.txt", "x\n");
      },
    };
    const halfway = (manifest: { modules: Record<string, unknown> }) =>
      manifest.modules.first !== undefined &&
      manifest.modules.second === undefined;
    const pair: AnswerableModule = {
      id: "pair",
      name: "pair",
      description: "Renders only with both or neither of first and second.",
      category: "devops",
      version: "0.0.1",
      requires: ["base"],
      observes: ["first", "second"],
      async apply() {},
      async onSiblingApplied(ctx) {
        await ctx.write("pair.txt", "partial\n");
        if (halfway(ctx.manifest)) throw new Error("first without second");
      },
      checkRender({ after }) {
        if (halfway(after.manifest)) {
          throw new AnswerError("pair: first without second.");
        }
      },
    };
    const modules = withTaskEnvSources([
      ...listBuiltInModules(),
      first,
      second,
      pair,
    ]);
    await init(modules, ["base", "pair"], {});
    const before = tree();

    expect(await add("second", modules)).toBe(1);

    expect(tree()).toEqual(before);
    expect(printed()).toContain("pair: first without second.");
  });
});
