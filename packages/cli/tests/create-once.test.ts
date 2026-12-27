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
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BASE_DIR,
  createCtx,
  createLogger,
  MANIFEST_PATH,
  type Manifest,
  type Module,
  readManifest,
  run,
  type UpgradeExec,
  writeManifest,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { doctorCommand } from "../src/commands/doctor";
import { initCommand } from "../src/commands/init";
import { ownershipCommand } from "../src/commands/ownership";
import { removeCommand } from "../src/commands/remove";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { outcomeExit } from "../src/results/command-io";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];
const SEEDED_ROUTES = "apps/backend/src/routes/app.ts";
const OK = { stdout: "", stderr: "", exitCode: 0 };

let root: string;
let commands: string[];
let printed: string[];
const offline: UpgradeExec = async (cmd, args) => {
  commands.push([cmd, ...args].join(" "));
  return OK;
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "anbase-cli-create-once-"));
  commands = [];
  printed = [];
  const capture = (...parts: unknown[]) => {
    printed.push(parts.map(String).join(" "));
  };
  spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed.push(String(chunk));
    return true;
  });
  spyOn(console, "log").mockImplementation(capture);
  spyOn(console, "error").mockImplementation(capture);
});

afterEach(() => {
  mock.restore();
  rmSync(root, { recursive: true, force: true });
});

const output = () => printed.join("\n");

/** Every file under `dir`, `.anbase/manifest.json` included. */
function snapshot(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else files[path] = readFileSync(join(dir, path), "utf8");
    }
  };
  walk("");
  return files;
}

async function manifestAt(dir: string): Promise<Manifest> {
  const manifest = await readManifest(dir);
  if (!manifest) throw new Error("no manifest");
  return manifest;
}

async function initApi(): Promise<string> {
  const code = await initCommand({
    appName: "demo",
    preset: "api",
    scope: undefined,
    yes: true,
    force: false,
    cwd: root,
    answers: [],
    exec: offline,
  });
  expect(code).toBe(0);
  return join(root, "demo");
}

/** A project scaffolded by a CLI before create-once: no ownership field, stored bases. */
async function managedApi(): Promise<string> {
  const dir = join(root, "managed");
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: offline,
  });
  await run(ctx, modulesByIds(API));
  return dir;
}

describe("anbase init", () => {
  test("records a create-once project: no .anbase/base, no files record", async () => {
    const dir = await initApi();
    const manifest = await manifestAt(dir);
    expect(manifest.ownership).toBe("create-once");
    expect(Object.keys(manifest.modules).sort()).toEqual(
      [...API, "compose", "db", "turborepo"].sort(),
    );
    expect(existsSync(join(dir, BASE_DIR))).toBe(false);
    const written = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
    expect(written.version).toBe(3);
    expect("files" in written).toBe(false);
    expect(existsSync(join(dir, SEEDED_ROUTES))).toBe(true);
  });
});

describe("anbase add --dry-run", () => {
  test("lists files, installs, commands and answers, and writes nothing", async () => {
    const dir = await initApi();
    const before = snapshot(dir);
    commands = [];

    const code = await addCommand({
      moduleId: "cache",
      yes: false,
      force: false,
      dryRun: true,
      cwd: dir,
      answers: [],
      exec: offline,
    }).then(outcomeExit);

    expect(code).toBe(0);
    expect(snapshot(dir)).toEqual(before);
    expect(commands).toEqual([]);
    const text = output();
    expect(text).toMatch(
      /create\s+apps\/backend\/src\/lib\/cache\.ts \(cache\)/,
    );
    expect(text).toMatch(/update\s+compose\.yaml/);
    expect(text).toContain("apps/backend: bun add @anbase/cache@^");
    expect(text).toContain("cache: (none)");
    expect(text).toContain("Dry run: nothing written.");
  });

  test("shows the answers it would record", async () => {
    const dir = await initApi();
    const code = await addCommand({
      moduleId: "storage",
      yes: true,
      force: false,
      dryRun: true,
      cwd: dir,
      answers: ["storage.r2Binding=FILES"],
      exec: offline,
    }).then(outcomeExit);
    expect(code).toBe(0);
    expect(output()).toContain("storage.r2Binding=FILES");
    expect((await manifestAt(dir)).modules.storage).toBeUndefined();
  });
});

describe("anbase upgrade on a create-once project", () => {
  const changed = (): Module[] =>
    listBuiltInModules().map((module) => {
      if (module.id !== "backend") return module;
      return {
        ...module,
        version: "99.0.0",
        changes: [
          {
            kind: "note",
            version: "99.0.0",
            summary: "The health route moved to src/routes/health.ts",
            steps: ["Move the .get() call from routes/index.ts"],
          },
        ],
      };
    });

  test("lists the notes and records the versions, without touching a file", async () => {
    const dir = await initApi();
    const before = snapshot(dir);
    const base = {
      moduleIds: [],
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      cwd: dir,
      modules: changed(),
      exec: offline,
    };

    expect(
      await upgradeCommand({ ...base, apply: false }).then(outcomeExit),
    ).toBe(0);
    expect(output()).toContain(
      "backend 99.0.0  The health route moved to src/routes/health.ts",
    );
    expect(output()).toContain("- Move the .get() call from routes/index.ts");
    expect(snapshot(dir)).toEqual(before);

    expect(
      await upgradeCommand({ ...base, apply: true }).then(outcomeExit),
    ).toBe(0);
    const after = snapshot(dir);
    const { [MANIFEST_PATH]: manifestText, ...rest } = after;
    const { [MANIFEST_PATH]: _, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(JSON.parse(manifestText ?? "{}").modules.backend.version).toBe(
      "99.0.0",
    );

    printed = [];
    expect(
      await upgradeCommand({ ...base, apply: false }).then(outcomeExit),
    ).toBe(0);
    expect(output()).not.toContain("The health route moved");
  });

  test("never lowers a recorded module or CLI version", async () => {
    const dir = await initApi();
    const manifest = await manifestAt(dir);
    const backend = manifest.modules.backend;
    if (!backend) throw new Error("backend not applied");
    backend.version = "99.0.0";
    manifest.cliVersion = "99.0.0";
    await writeManifest(dir, manifest);
    const code = await upgradeCommand({
      moduleIds: [],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      cwd: dir,
      exec: offline,
    }).then(outcomeExit);
    expect(code).toBe(0);
    const after = await manifestAt(dir);
    expect(after.modules.backend?.version).toBe("99.0.0");
    expect(after.cliVersion).toBe("99.0.0");
  });

  test("refuses the flags that rewrite generated files", async () => {
    const dir = await initApi();
    const code = await upgradeCommand({
      moduleIds: [],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers: ["backend.healthPath=/api/healthz"],
      assumeDefaults: false,
      cwd: dir,
      exec: offline,
    }).then(outcomeExit);
    expect(code).toBe(2);
    expect(output()).toContain(
      "--answer only apply to a managed project. This project owns its generated files (create-once)",
    );
  });
});

describe("anbase remove on a create-once project", () => {
  test("keeps the module's seeded file with no files record", async () => {
    const dir = await initApi();
    const seeded = join(dir, "packages/db/src/app.ts");
    writeFileSync(seeded, "export const mine = 1;\n");
    const code = await removeCommand({ moduleId: "db", yes: true, cwd: dir });
    expect(code).toBe(0);
    expect(existsSync(join(dir, "packages/db/src/client.ts"))).toBe(false);
    expect(readFileSync(seeded, "utf8")).toBe("export const mine = 1;\n");
    expect((await manifestAt(dir)).modules.db).toBeUndefined();
  });
});

describe("anbase ownership create-once", () => {
  test("dry run writes nothing; --apply drops the bases and file record, keeps modules", async () => {
    const dir = await managedApi();
    const before = await manifestAt(dir);
    expect(Object.keys(before.files).length).toBeGreaterThan(0);
    expect(existsSync(join(dir, BASE_DIR))).toBe(true);
    const files = snapshot(dir);

    expect(
      await ownershipCommand({
        target: "create-once",
        apply: false,
        cwd: dir,
      }).then(outcomeExit),
    ).toBe(0);
    expect(snapshot(dir)).toEqual(files);
    expect(output()).toMatch(
      /Deletes \.anbase\/base\/ \(\d+ stored file\(s\)\)/,
    );

    expect(
      await ownershipCommand({
        target: "create-once",
        apply: true,
        cwd: dir,
      }).then(outcomeExit),
    ).toBe(0);
    expect(existsSync(join(dir, BASE_DIR))).toBe(false);
    const after = await manifestAt(dir);
    expect(after.ownership).toBe("create-once");
    expect(after.files).toEqual({});
    expect(after.modules).toEqual(before.modules);
    const { [MANIFEST_PATH]: _m, ...projectAfter } = snapshot(dir);
    const projectBefore = Object.fromEntries(
      Object.entries(files).filter(
        ([path]) => path !== MANIFEST_PATH && !path.startsWith(`${BASE_DIR}/`),
      ),
    );
    expect(projectAfter).toEqual(projectBefore);

    printed = [];
    expect(
      await ownershipCommand({
        target: "create-once",
        apply: true,
        cwd: dir,
      }).then(outcomeExit),
    ).toBe(0);
    expect(output()).toContain("already create-once");
  });

  test("refuses while an owned file holds upgrade conflict markers", async () => {
    const dir = await managedApi();
    const path = join(dir, "apps/backend/src/index.ts");
    writeFileSync(
      path,
      `<<<<<<< local\na\n=======\nb\n>>>>>>> anbase\n${readFileSync(path, "utf8")}`,
    );
    const code = await ownershipCommand({
      target: "create-once",
      apply: true,
      cwd: dir,
    }).then(outcomeExit);
    expect(code).toBe(1);
    expect(output()).toContain("apps/backend/src/index.ts");
    expect(existsSync(join(dir, BASE_DIR))).toBe(true);
  });

  test("an unknown target exits 2 naming the valid one", async () => {
    const code = await ownershipCommand({
      target: "managed",
      apply: false,
      cwd: root,
    }).then(outcomeExit);
    expect(code).toBe(2);
    expect(output()).toContain(
      "Unknown ownership mode: managed. A project converts to create-once.",
    );
  });

  test("a managed project keeps working: doctor names its mode and file kinds", async () => {
    const dir = await managedApi();
    await doctorCommand({ cwd: dir, modules: listBuiltInModules() });
    expect(output()).toContain("ownership: managed");
    expect(output()).toContain("anbase ownership create-once");
  });
});
