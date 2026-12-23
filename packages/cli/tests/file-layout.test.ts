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
import { createCtx, createLogger, type Module, run } from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { removeCommand } from "../src/commands/remove";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { outcomeExit } from "../src/results/command-io";
import {
  parseUpgradeConfig,
  parseUpgradeFiles,
  UpgradeFilesError,
} from "../src/upgrade-files";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const WRANGLER = "wrangler.jsonc";
const CONFIG_FILE = "anbase.config.ts";
const LAYOUT_CONFIG =
  'export default { modules: [], upgrade: { files: { "wrangler.jsonc": { layout: { indent: "\\t" } }, ".env.example": { layout: { eol: "\\r\\n" } } } } };\n';

const base: Module = {
  id: "floor",
  name: "floor",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write("README.md", "# demo\n");
  },
};

const worker: Module = {
  id: "worker",
  name: "worker",
  description: "",
  category: "devops",
  version: "0.1.0",
  async apply(ctx) {
    const config = { name: "api", env: { dev: { vars: { A: "1" } } } };
    await ctx.write(WRANGLER, `${JSON.stringify(config, null, 2)}\n`);
    await ctx.addEnv({ API_URL: { value: "x" } });
  },
  async revert(ctx) {
    await ctx.deleteFile(WRANGLER);
    await ctx.removeEnv(["API_URL"]);
  },
};

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-file-layout-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "empty",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [base]);
});

afterEach(() => {
  logSpy.mockRestore();
  errorSpy.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

const local = (path: string) => readFileSync(join(dir, path), "utf8");

function add(moduleId: string) {
  return addCommand({
    moduleId,
    yes: true,
    force: false,
    cwd: dir,
    answers: [],
    modules: [base, worker],
    exec: async () => OK,
  }).then(outcomeExit);
}

function upgrade() {
  return upgradeCommand({
    moduleIds: [],
    apply: false,
    adopt: [],
    keep: [],
    take: [],
    answers: [],
    assumeDefaults: false,
    cwd: dir,
    modules: [base, worker],
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("anbase add writes in the layout anbase.config.ts sets", () => {
  test("without upgrade.files, the module's own layout", async () => {
    expect(await add("worker")).toBe(0);
    expect(local(WRANGLER)).toContain('\n  "name": "api"');
    expect(local(".env.example")).not.toContain("\r\n");
  });

  test("with a layout, the first write uses it and the upgrade render agrees", async () => {
    writeFileSync(join(dir, CONFIG_FILE), LAYOUT_CONFIG);
    expect(await add("worker")).toBe(0);
    expect(local(WRANGLER)).toBe(
      '{\n\t"name": "api",\n\t"env": {\n\t\t"dev": {\n\t\t\t"vars": {\n\t\t\t\t"A": "1"\n\t\t\t}\n\t\t}\n\t}\n}\n',
    );
    expect(local(".env.example")).toBe("API_URL=x\r\n\r\n");
    expect(await upgrade()).toBe(0);
    expect(printed()).toMatch(/unchanged\s+wrangler\.jsonc/);
    expect(printed()).not.toContain("fast-forward");
  });

  test("a malformed entry stops anbase add before anything is written", async () => {
    writeFileSync(
      join(dir, CONFIG_FILE),
      'export default { modules: [], upgrade: { files: { "wrangler.jsonc": { newKeys: "middle" } } } };\n',
    );
    expect(await add("worker")).toBe(1);
    const errors = errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(errors).toContain("newKeys must be one of render, end");
  });
});

describe("parseUpgradeFiles newKeys", () => {
  test("takes render or end", () => {
    expect(
      parseUpgradeFiles("upgrade.files", { "a.json": { newKeys: "end" } }),
    ).toEqual({ "a.json": { newKeys: "end" } });
  });

  test("refuses anything else, naming the valid values", () => {
    expect(() =>
      parseUpgradeFiles("upgrade.files", { "a.json": { newKeys: "top" } }),
    ).toThrow(
      new UpgradeFilesError(
        'upgrade.files["a.json"].newKeys must be one of render, end, not "top".',
      ),
    );
  });
});

const INLINE_WORKER = `{
  id: "worker", name: "worker", description: "", category: "devops", version: "0.1.0",
  async apply(ctx) { await ctx.addEnv({ API_URL: { value: "x" } }); },
  async revert(ctx) { await ctx.removeEnv(["API_URL"]); },
}`;

describe("anbase remove reads the same config", () => {
  test("its edits are written in the configured layout", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      log: createLogger({ quiet: true }),
    });
    await run(ctx, [worker]);
    writeFileSync(
      join(dir, CONFIG_FILE),
      `export default { modules: [${INLINE_WORKER}], upgrade: { files: { ".env.example": { layout: { eol: "\\r\\n" } } } } };\n`,
    );
    expect(
      await removeCommand({ moduleId: "worker", yes: true, cwd: dir }),
    ).toBe(0);
    expect(local(".env.example")).toBe("# API_URL=x\r\n\r\n");
  });

  test("a malformed entry exits 1 before anything is removed", async () => {
    await add("worker");
    writeFileSync(
      join(dir, CONFIG_FILE),
      'export default { modules: [], upgrade: { newKeys: "middle" } };\n',
    );
    expect(
      await removeCommand({ moduleId: "worker", yes: true, cwd: dir }),
    ).toBe(1);
    const errors = errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(errors).toContain("upgrade.newKeys must be one of render, end");
    expect(local(WRANGLER)).toContain('"name"');
  });
});

describe("parseUpgradeConfig", () => {
  const where = "anbase.config.ts: upgrade";

  test("reads the project-wide layout and newKeys next to files", () => {
    expect(
      parseUpgradeConfig(where, {
        layout: { indent: "\t" },
        newKeys: "end",
        files: { "a.json": { layout: { eol: "\n" } } },
      }),
    ).toEqual({
      files: { "a.json": { layout: { eol: "\n" } } },
      defaults: { layout: { indent: "\t" }, newKeys: "end" },
    });
    expect(parseUpgradeConfig(where, undefined)).toEqual({
      files: {},
      defaults: {},
    });
  });

  test("refuses an unknown key and a bad value, naming the valid ones", () => {
    expect(() => parseUpgradeConfig(where, { indent: 2 })).toThrow(
      "anbase.config.ts: upgrade takes files, layout, newKeys; unknown: indent.",
    );
    expect(() => parseUpgradeConfig(where, { layout: { eol: "\r" } })).toThrow(
      "anbase.config.ts: upgrade.layout.eol must be one of",
    );
  });

  test("a tab indent for a YAML file is refused, by name or by format", () => {
    expect(() =>
      parseUpgradeFiles("upgrade.files", {
        "compose.yaml": { layout: { indent: "\t" } },
      }),
    ).toThrow(
      'upgrade.files["compose.yaml"].layout.indent must be spaces for a YAML file, not a tab.',
    );
    expect(() =>
      parseUpgradeFiles("upgrade.files", {
        "services.conf": { format: "yaml", layout: { indent: "\t" } },
      }),
    ).toThrow(UpgradeFilesError);
  });
});

describe("a malformed upgrade config found while loading modules", () => {
  const malformed =
    "export default { modules: [], upgrade: { layout: { indent: 2 } } };\n";

  test("anbase add exits 1 with the message", async () => {
    writeFileSync(join(dir, CONFIG_FILE), malformed);
    const code = await addCommand({
      moduleId: "worker",
      yes: true,
      force: false,
      cwd: dir,
      answers: [],
      exec: async () => OK,
    }).then(outcomeExit);
    expect(code).toBe(1);
    const errors = errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(errors).toContain("upgrade.layout.indent must be spaces or one tab");
  });

  test("anbase upgrade exits 1 with the message", async () => {
    writeFileSync(join(dir, CONFIG_FILE), malformed);
    const code = await upgradeCommand({
      moduleIds: [],
      apply: false,
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      cwd: dir,
      format: noFormat,
      formatWritten: noFormat,
      exec: async () => OK,
    }).then(outcomeExit);
    expect(code).toBe(1);
  });
});

describe("github-actions under a project-wide layout", () => {
  const LAYOUT =
    'export default { modules: [], upgrade: { layout: { eol: "\\r\\n", indent: "    " } } };\n';
  const CI = ".github/workflows/ci.yml";
  let project: string;
  let warnSpy: ReturnType<typeof spyOn<Console, "warn">>;

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "anbase-cli-actions-layout-"));
    warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    const ctx = await createCtx({
      cwd: project,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      log: createLogger({ quiet: true }),
      exec: async () => OK,
    });
    const [baseModule] = modulesByIds(["base"]);
    if (!baseModule) throw new Error("no base module");
    await run(ctx, [baseModule], { answers: {} });
    writeFileSync(join(project, CONFIG_FILE), LAYOUT);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    rmSync(project, { recursive: true, force: true });
  });

  const read = (path: string) => readFileSync(join(project, path), "utf8");
  const warned = () =>
    warnSpy.mock.calls.map((call) => call.join(" ")).join("\n");

  function addBuiltIn(moduleId: string, answers: string[] = [], force = false) {
    return addCommand({
      moduleId,
      yes: true,
      force,
      cwd: project,
      answers,
      modules: listBuiltInModules(),
      exec: async () => OK,
    }).then(outcomeExit);
  }

  test("add writes the workflows in the layout", async () => {
    expect(await addBuiltIn("github-actions")).toBe(0);
    expect(read(CI)).toContain("\r\n");
    expect(read(CI)).toContain("\r\n    ");
  });

  test("--force with a new answer rewrites the unedited workflows", async () => {
    expect(await addBuiltIn("github-actions")).toBe(0);
    expect(
      await addBuiltIn(
        "github-actions",
        ["github-actions.runner=ubuntu-22.04"],
        true,
      ),
    ).toBe(0);
    expect(read(CI)).toContain("ubuntu-22.04");
    expect(warned()).not.toContain("has local changes");
  });

  test("a sibling add rewrites them", async () => {
    expect(await addBuiltIn("github-actions")).toBe(0);
    expect(read(CI)).not.toContain("bun run typecheck");
    expect(await addBuiltIn("turborepo")).toBe(0);
    expect(read(CI)).toContain("bun run typecheck");
    expect(warned()).not.toContain("has local changes");
  });

  test("remove deletes the unedited workflows", async () => {
    expect(await addBuiltIn("github-actions")).toBe(0);
    expect(
      await removeCommand({
        moduleId: "github-actions",
        yes: true,
        cwd: project,
      }),
    ).toBe(0);
    expect(existsSync(join(project, CI))).toBe(false);
    expect(warned()).not.toContain("has local changes");
  });

  // anbase.config.ts is imported once per process, so the layout is set
  // between the two runs rather than changed.
  test("a workflow written before the layout was set is rewritten in it", async () => {
    rmSync(join(project, CONFIG_FILE));
    expect(await addBuiltIn("github-actions")).toBe(0);
    expect(read(CI)).not.toContain("\r\n");
    writeFileSync(join(project, CONFIG_FILE), LAYOUT);
    expect(
      await addBuiltIn(
        "github-actions",
        ["github-actions.runner=ubuntu-22.04"],
        true,
      ),
    ).toBe(0);
    expect(read(CI)).toContain("ubuntu-22.04");
    expect(read(CI)).toContain("\r\n");
    expect(warned()).not.toContain("has local changes");
  });

  test("an edited workflow is still kept", async () => {
    expect(await addBuiltIn("github-actions")).toBe(0);
    writeFileSync(join(project, CI), `${read(CI)}# mine\r\n`);
    expect(
      await addBuiltIn(
        "github-actions",
        ["github-actions.runner=ubuntu-22.04"],
        true,
      ),
    ).toBe(0);
    expect(read(CI)).toContain("# mine");
    expect(read(CI)).not.toContain("ubuntu-22.04");
    expect(warned()).toContain(`${CI} has local changes`);
  });
});

describe("terraform with a format override on a generated file", () => {
  const IGNORE = "infra/terraform/.gitignore";
  const CONFIG = `export default { modules: [], upgrade: { files: { "${IGNORE}": { format: "env", layout: { eol: "\\r\\n" } } } } };\n`;
  let project: string;
  let warnSpy: ReturnType<typeof spyOn<Console, "warn">>;

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "anbase-cli-terraform-layout-"));
    warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    const ctx = await createCtx({
      cwd: project,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      log: createLogger({ quiet: true }),
      exec: async () => OK,
    });
    await run(ctx, modulesByIds(["base"]), { answers: {} });
    writeFileSync(join(project, CONFIG_FILE), CONFIG);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    rmSync(project, { recursive: true, force: true });
  });

  const warned = () =>
    warnSpy.mock.calls.map((call) => call.join(" ")).join("\n");

  function addTerraform(answers: string[] = [], force = false) {
    return addCommand({
      moduleId: "terraform",
      yes: true,
      force,
      cwd: project,
      answers,
      modules: listBuiltInModules(),
      exec: async () => OK,
    }).then(outcomeExit);
  }

  test("a re-apply and remove treat the laid-out file as generated", async () => {
    expect(await addTerraform()).toBe(0);
    expect(readFileSync(join(project, IGNORE), "utf8")).toContain("\r\n");
    expect(await addTerraform(["terraform.terraformBinary=tofu"], true)).toBe(
      0,
    );
    expect(warned()).not.toContain(`${IGNORE} has local changes`);
    expect(
      await removeCommand({ moduleId: "terraform", yes: true, cwd: project }),
    ).toBe(0);
    expect(existsSync(join(project, IGNORE))).toBe(false);
  });
});
