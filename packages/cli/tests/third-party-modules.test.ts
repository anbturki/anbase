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
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  newManifest,
  prompts,
  readManifest,
  type UpgradeExec,
  writeManifest,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { doctorCommand } from "../src/commands/doctor";
import { listCommand } from "../src/commands/list";
import { upgradeCommand } from "../src/commands/upgrade";
import {
  CONFIG_FILE,
  listBuiltInModules,
  MODULE_KEYWORD,
} from "../src/discovery";
import { printable } from "../src/printable";
import { REGISTRATION, registerModulePackage } from "../src/register-module";
import { outcomeExit } from "../src/results/command-io";

const PKG = "@acme/anbase-extra";
const MODULE_ID = "extra";
const APPLIED_FILE = "extra.txt";

let dir: string;
let logs: string[];

function pkgDir(name = PKG): string {
  return join(dir, "node_modules", name);
}

function marker(name = PKG): string {
  return join(pkgDir(name), "imported");
}

function installKeywordPackage(name = PKG, id = MODULE_ID): void {
  mkdirSync(pkgDir(name), { recursive: true });
  writeFileSync(
    join(pkgDir(name), "package.json"),
    JSON.stringify({
      name,
      version: "1.2.3",
      type: "module",
      main: "./index.js",
      keywords: [MODULE_KEYWORD],
    }),
  );
  writeFileSync(
    join(pkgDir(name), "index.js"),
    [
      `import { writeFileSync } from "node:fs";`,
      `writeFileSync(${JSON.stringify(marker(name))}, "yes");`,
      `export default { id: ${JSON.stringify(id)}, name: "x", description: "x", category: "devops", version: "0.0.1",`,
      `  apply: async (ctx) => { await ctx.write(${JSON.stringify(APPLIED_FILE)}, "hi\\n"); } };`,
    ].join("\n"),
  );
}

function declare(name = PKG): void {
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "app", devDependencies: { [name]: "1.2.3" } }),
  );
}

function add(moduleId: string, yes = true) {
  return addCommand({
    moduleId,
    yes,
    force: false,
    cwd: dir,
    answers: [],
  }).then(outcomeExit);
}

function printed(): string {
  return logs.join("\n");
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-third-party-"));
  logs = [];
  const capture = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  spyOn(console, "log").mockImplementation(capture);
  spyOn(console, "error").mockImplementation(capture);
  spyOn(console, "warn").mockImplementation(capture);
  spyOn(prompts, "intro").mockImplementation(() => {});
  spyOn(prompts, "note").mockImplementation(capture);
  spyOn(prompts, "outro").mockImplementation(capture);
  await writeManifest(
    dir,
    newManifest({ scope: "@acme", appName: "app", preset: "empty" }),
  );
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

describe("an installed keyword package is not imported", () => {
  test("by list, doctor or upgrade", async () => {
    installKeywordPackage();
    declare();

    await listCommand({ cwd: dir });
    expect(printed()).toContain(PKG);
    expect(await doctorCommand({ cwd: dir })).toBe(0);
    const upgraded = await upgradeCommand({
      moduleIds: [],
      apply: false,
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      cwd: dir,
      format: async () => {},
      formatWritten: async () => {},
    }).then(outcomeExit);
    expect(upgraded).toBe(0);
    expect(existsSync(marker())).toBe(false);
  });

  test("by add of another id, which names it as unregistered", async () => {
    installKeywordPackage();
    expect(await add("nope")).toBe(1);
    expect(printed()).toContain(`not registered: ${PKG}`);
    expect(existsSync(marker())).toBe(false);
  });

  test("by upgrade and doctor, which warn about an applied unregistered module", async () => {
    installKeywordPackage();
    const manifest = newManifest({
      scope: "@acme",
      appName: "app",
      preset: "empty",
    });
    manifest.modules[MODULE_ID] = {
      version: "0.0.1",
      appliedAt: "2026-09-24T00:00:00.000Z",
    };
    await writeManifest(dir, manifest);
    await doctorCommand({ cwd: dir });
    expect(printed()).toContain(
      `Applied but not loaded, so left out: ${MODULE_ID}`,
    );
    expect(printed()).toContain(`anbase add <package>\`: ${PKG}`);
    expect(existsSync(marker())).toBe(false);
  });
});

describe("anbase add <package>", () => {
  test("--yes registers the package in anbase.config.ts, imports and applies it", async () => {
    installKeywordPackage();
    declare();
    expect(await add(PKG)).toBe(0);
    expect(existsSync(marker())).toBe(true);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(
      `export default {\n  modules: [${JSON.stringify(PKG)}],\n};\n`,
    );
    expect(readFileSync(join(dir, APPLIED_FILE), "utf8")).toBe("hi\n");
    expect((await readManifest(dir))?.modules[MODULE_ID]).toBeDefined();
    expect(printed()).toContain("Install scripts:  none");
  });

  test("asks before importing, defaulting to No, and a No imports and writes nothing", async () => {
    installKeywordPackage();
    declare();
    const confirm = spyOn(prompts, "confirm").mockResolvedValue(false);
    expect(await add(PKG, false)).toBe(1);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0].initialValue).toBe(false);
    expect(existsSync(marker())).toBe(false);
    expect(existsSync(join(dir, CONFIG_FILE))).toBe(false);
  });

  test("refuses a package the root package.json does not declare", async () => {
    installKeywordPackage();
    expect(await add(PKG)).toBe(1);
    expect(printed()).toContain(`bun add -d ${PKG}`);
    expect(existsSync(marker())).toBe(false);
    expect(existsSync(join(dir, CONFIG_FILE))).toBe(false);
  });

  test("refuses a package whose module id is already taken", async () => {
    installKeywordPackage(PKG, "biome");
    declare();
    expect(await add(PKG)).toBe(1);
    expect(printed()).toContain('declares module id "biome"');
    expect(existsSync(join(dir, CONFIG_FILE))).toBe(false);
  });

  test("a registered package applies by name without asking again", async () => {
    installKeywordPackage();
    writeFileSync(
      join(dir, CONFIG_FILE),
      `export default { modules: [${JSON.stringify(PKG)}] };\n`,
    );
    const confirm = spyOn(prompts, "confirm").mockResolvedValue(true);
    expect(await add(PKG, false)).toBe(0);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0].message).toBe("Apply?");
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(
      `export default { modules: [${JSON.stringify(PKG)}] };\n`,
    );
  });
});

describe("anbase add <package> for a module the manifest already records", () => {
  test("registers it and reports noop, so upgrade loads it again", async () => {
    installKeywordPackage();
    declare();
    const manifest = newManifest({
      scope: "@acme",
      appName: "app",
      preset: "empty",
    });
    manifest.modules[MODULE_ID] = {
      version: "0.0.1",
      appliedAt: "2026-09-24T00:00:00.000Z",
    };
    await writeManifest(dir, manifest);
    expect(await add(PKG)).toBe(0);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toContain(
      JSON.stringify(PKG),
    );
    expect(existsSync(join(dir, APPLIED_FILE))).toBe(false);
  });
});

describe("anbase add <package> with a config it cannot edit", () => {
  test("writes and applies nothing and prints the entry to add", async () => {
    installKeywordPackage();
    declare();
    const source = "const modules = [];\nexport default { modules };\n";
    writeFileSync(join(dir, CONFIG_FILE), source);
    expect(await add(PKG)).toBe(1);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(source);
    expect(existsSync(join(dir, APPLIED_FILE))).toBe(false);
    expect(printed()).toContain(`modules: [${JSON.stringify(PKG)}, ...]`);
  });
});

describe("registerModulePackage", () => {
  test("prepends to an existing modules array", async () => {
    writeFileSync(join(dir, "local.ts"), `export default { id: "local" };\n`);
    writeFileSync(
      join(dir, CONFIG_FILE),
      `import local from "./local";\nexport default { modules: [local] };\n`,
    );
    expect(await registerModulePackage(dir, PKG)).toBe(REGISTRATION.updated);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(
      `import local from "./local";\nexport default { modules: [${JSON.stringify(PKG)}, local] };\n`,
    );
  });

  test("fills an empty modules array without a trailing comma", async () => {
    writeFileSync(join(dir, CONFIG_FILE), "export default { modules: [] };\n");
    expect(await registerModulePackage(dir, PKG)).toBe(REGISTRATION.updated);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(
      `export default { modules: [${JSON.stringify(PKG)}] };\n`,
    );
  });

  test("leaves a config it cannot edit safely untouched", async () => {
    const source = "const modules = [];\nexport default { modules };\n";
    writeFileSync(join(dir, CONFIG_FILE), source);
    expect(await registerModulePackage(dir, PKG)).toBe(REGISTRATION.manual);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(source);
  });

  test("restores a config whose only match is in a comment", async () => {
    const source = `// e.g. modules: ["other"]\nconst modules = [];\nexport default { modules };\n`;
    writeFileSync(join(dir, CONFIG_FILE), source);
    expect(await registerModulePackage(dir, PKG)).toBe(REGISTRATION.manual);
    expect(readFileSync(join(dir, CONFIG_FILE), "utf8")).toBe(source);
  });

  test("rejects a value that is not a package name", async () => {
    expect(registerModulePackage(dir, '"];process.exit(1);//')).rejects.toThrow(
      "Not a package name",
    );
  });
});

describe("printable", () => {
  test("drops bidi overrides and zero-width characters", () => {
    expect(
      printable(
        "safe\u202egnp.exe\u2066\u2069\u200b\u200c\u200d\u200e\u200f\ufeff",
      ),
    ).toBe("safegnp.exe");
  });

  test("drops terminal control sequences from package metadata", () => {
    expect(printable("1.0.0\u001b[2J\u0007\u009b")).toBe("1.0.0[2J");
  });
});

describe("a registered module's taskEnv reaches turbo.json", () => {
  const offline: UpgradeExec = async () => ({
    stdout: "",
    stderr: "",
    exitCode: 0,
  });

  function installTaskEnvPackage(): void {
    mkdirSync(pkgDir(), { recursive: true });
    writeFileSync(
      join(pkgDir(), "package.json"),
      JSON.stringify({
        name: PKG,
        version: "1.2.3",
        type: "module",
        main: "./index.js",
        keywords: [MODULE_KEYWORD],
      }),
    );
    writeFileSync(
      join(pkgDir(), "index.js"),
      [
        `export default { id: ${JSON.stringify(MODULE_ID)}, name: "x", description: "x", category: "devops", version: "0.0.1",`,
        `  apply: async () => {},`,
        `  taskEnv: () => [{ name: "EXTRA_KEY", tasks: ["test"], credential: true }] };`,
      ].join("\n"),
    );
  }

  test("add <package> declares its variables when the loaded list lacks it", async () => {
    installTaskEnvPackage();
    declare();
    const modules = listBuiltInModules();
    const base = { yes: true, force: false, cwd: dir, answers: [], modules };
    expect(
      await addCommand({ ...base, moduleId: "turborepo", exec: offline }).then(
        outcomeExit,
      ),
    ).toBe(0);
    expect(
      await addCommand({ ...base, moduleId: PKG, exec: offline }).then(
        outcomeExit,
      ),
    ).toBe(0);
    const turbo = JSON.parse(readFileSync(join(dir, "turbo.json"), "utf8"));
    expect(turbo.tasks.test.passThroughEnv).toEqual(["EXTRA_KEY"]);
  });
});
