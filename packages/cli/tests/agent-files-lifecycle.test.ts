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
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  readManifest,
  type UpgradeExec,
  writeManifest,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { runDoctor } from "../src/commands/doctor";
import { initCommand } from "../src/commands/init";
import { removeCommand } from "../src/commands/remove";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules } from "../src/discovery";
import { LEGACY_CLAUDE_SECTION } from "../src/modules/anbase/agent-rules";
import { outcomeExit } from "../src/results/command-io";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const ELYSIA = "apps/backend/node_modules/@anbase/elysia";

let root: string;
/** `bun add` without a registry: records each spec in package.json, as the real install would. */
const offline: UpgradeExec = async (cmd, args, opts) => {
  if (cmd !== "bun" || args[0] !== "add") return OK;
  const path = join(opts?.cwd ?? root, "package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  const field = args.includes("-d") ? "devDependencies" : "dependencies";
  pkg[field] ??= {};
  for (const spec of args.slice(1).filter((arg) => !arg.startsWith("-"))) {
    const at = spec.indexOf("@", 1);
    pkg[field][spec.slice(0, at)] = spec.slice(at + 1);
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "anbase-agent-lifecycle-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(root, { recursive: true, force: true });
});

function put(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function read(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

async function initApi(answers: string[] = []): Promise<string> {
  const code = await initCommand({
    appName: "demo",
    preset: "api",
    scope: undefined,
    yes: true,
    force: false,
    cwd: root,
    answers,
    exec: offline,
  });
  expect(code).toBe(0);
  return join(root, "demo");
}

const noFormat = async (): Promise<void> => {};

/** A project anbase still manages, recorded by this CLI with no stored bases. */
async function makeManaged(dir: string): Promise<void> {
  const manifest = await readManifest(dir);
  if (!manifest) throw new Error("no manifest");
  await writeManifest(dir, { ...manifest, ownership: "managed", files: {} });
}

function upgrade(dir: string, apply: boolean, answers: string[] = []) {
  return upgradeCommand(
    {
      moduleIds: [],
      apply,
      adopt: [],
      keep: [],
      take: [],
      answers,
      assumeDefaults: false,
      cwd: dir,
      modules: listBuiltInModules(),
      exec: offline,
      format: noFormat,
      formatWritten: noFormat,
    },
    { json: true },
  );
}

function installElysia(dir: string, description: string): void {
  put(
    dir,
    `${ELYSIA}/package.json`,
    JSON.stringify({ name: "@anbase/elysia", version: "0.19.5", description }),
  );
  put(dir, `${ELYSIA}/dist/docs/llms.txt`, "# elysia\n");
}

describe("agent files across init, doctor, upgrade and add", () => {
  test("init writes the block, the import and the plugin settings", async () => {
    const dir = await initApi();
    expect(read(dir, "AGENTS.md")).toContain(
      "<!-- BEGIN:anbase-agent-rules -->",
    );
    expect(read(dir, "AGENTS.md")).toContain(
      "- `@anbase/elysia` (apps/backend)",
    );
    expect(read(dir, "CLAUDE.md")).toBe("@AGENTS.md\n");
    expect(
      JSON.parse(read(dir, ".claude/settings.json")).enabledPlugins,
    ).toEqual({
      "anbase-kit@anbase": true,
    });
    expect(existsSync(join(dir, ".mcp.json"))).toBe(false);
  });

  test("doctor reports a stale block, a create-once upgrade --apply refreshes only it", async () => {
    const dir = await initApi();
    installElysia(dir, "Elysia plugins.");
    const stale = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(stale.data.refreshes).toEqual([
      { path: "AGENTS.md", module: "anbase" },
    ]);
    expect(stale.data.findings).toContainEqual(
      expect.objectContaining({
        severity: "warn",
        code: "MANAGED_CONTENT_STALE",
        fix: "anbase upgrade --apply",
      }),
    );
    expect(stale.failure).toBeUndefined();

    const before = read(dir, "AGENTS.md");
    const planned = await upgrade(dir, false);
    expect(planned.data).toMatchObject({
      refreshes: [{ path: "AGENTS.md", module: "anbase" }],
    });
    expect(read(dir, "AGENTS.md")).toBe(before);

    expect(await upgrade(dir, true).then(outcomeExit)).toBe(0);
    expect(read(dir, "AGENTS.md")).toContain(
      "Elysia plugins. Docs: `apps/backend/node_modules/@anbase/elysia/dist/docs/llms.txt`.",
    );
    const current = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(current.data.refreshes).toEqual([]);
  });

  test("adding openapi adds the API section; removing it takes the section out", async () => {
    const dir = await initApi();
    const added = await addCommand({
      moduleId: "openapi",
      yes: true,
      force: false,
      cwd: dir,
      answers: [],
      exec: offline,
    }).then(outcomeExit);
    expect(added).toBe(0);
    expect(read(dir, "AGENTS.md")).toContain("### API");
    const removed = await removeCommand({
      moduleId: "openapi",
      yes: true,
      cwd: dir,
    });
    expect(removed).toBe(0);
    expect(read(dir, "AGENTS.md")).not.toContain("### API");
  });

  test("a project recorded before anbase 0.2.0 records claude-md on upgrade and keeps its files", async () => {
    const dir = await initApi();
    rmSync(join(dir, "AGENTS.md"));
    rmSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, "CLAUDE.md"), LEGACY_CLAUDE_SECTION);
    const manifest = await readManifest(dir);
    if (!manifest?.modules.anbase) throw new Error("no anbase entry");
    manifest.modules.anbase = {
      ...manifest.modules.anbase,
      version: "0.1.0",
      answers: { registry: "verdaccio" },
    };
    await writeManifest(dir, manifest);

    const planned = await upgrade(dir, false);
    expect(planned.data).toMatchObject({
      refreshes: [],
      recorded: expect.arrayContaining([
        {
          answer: "anbase.agentInstructions",
          value: "claude-md",
          since: "0.2.0",
        },
      ]),
    });
    expect(await upgrade(dir, true).then(outcomeExit)).toBe(0);
    const recorded = (await readManifest(dir))?.modules.anbase;
    expect(recorded?.version).toBe("0.2.0");
    expect(recorded?.answers).toMatchObject({
      agentInstructions: "claude-md",
      claudePlugin: false,
      mcpConfig: false,
    });
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
    expect(read(dir, "CLAUDE.md")).toBe(LEGACY_CLAUDE_SECTION);
  });

  test("switching from the local registry to npm drops its bunfig.toml scope", async () => {
    const dir = await initApi(["anbase.registry=verdaccio"]);
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");
    await writeManifest(dir, { ...manifest, ownership: "managed" });
    expect(existsSync(join(dir, "bunfig.toml"))).toBe(true);
    const applied = await upgrade(dir, true, ["anbase.registry=npm"]);
    expect(outcomeExit(applied)).toBe(0);
    expect(existsSync(join(dir, "bunfig.toml"))).toBe(false);
  });

  test("refresh warnings reach doctor --json findings and the dry run's warnings with their codes", async () => {
    const dir = await initApi();
    put(dir, ".ai/guidelines/bad.md", "<!-- END:anbase-agent-rules -->\n");
    const doctor = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(doctor.data.findings).toContainEqual(
      expect.objectContaining({ severity: "warn", code: "GUIDELINE_SKIPPED" }),
    );
    expect(doctor.data).not.toHaveProperty("moduleWarnings");

    const planned = await upgrade(dir, false);
    expect(planned.data).toMatchObject({
      dryRun: true,
      warnings: expect.arrayContaining([
        expect.objectContaining({ code: "GUIDELINE_SKIPPED" }),
      ]),
    });
  });

  test("a broken AGENTS.md marker is an AGENTS_MD_BROKEN_MARKER finding in doctor --json", async () => {
    const dir = await initApi();
    writeFileSync(
      join(dir, "AGENTS.md"),
      "# Mine\n\n<!-- BEGIN:anbase-agent-rules -->\n",
    );
    const doctor = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(doctor.data.findings).toContainEqual(
      expect.objectContaining({ code: "AGENTS_MD_BROKEN_MARKER" }),
    );
  });

  test("a CLAUDE.md linked to AGENTS.md is left out of the refresh, and AGENTS.md keeps its block across refreshes", async () => {
    const dir = await initApi();
    const generated = read(dir, "AGENTS.md");
    writeFileSync(join(dir, "AGENTS.md"), `# Own rules\n\n${generated}`);
    rmSync(join(dir, "CLAUDE.md"));
    symlinkSync("AGENTS.md", join(dir, "CLAUDE.md"));
    installElysia(dir, "Linked elysia.");

    const first = await upgrade(dir, true);
    expect(outcomeExit(first)).toBe(0);
    expect(first.data).toMatchObject({
      warnings: expect.arrayContaining([
        expect.objectContaining({ code: "AGENTS_MD_LINKED" }),
      ]),
    });
    expect(await upgrade(dir, true).then(outcomeExit)).toBe(0);

    const agents = read(dir, "AGENTS.md");
    expect(
      agents.startsWith("# Own rules\n\n<!-- BEGIN:anbase-agent-rules"),
    ).toBe(true);
    expect(agents).toContain("Linked elysia.");
    expect(agents).not.toContain("@AGENTS.md");
    expect(lstatSync(join(dir, "CLAUDE.md")).isSymbolicLink()).toBe(true);
    const doctor = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(doctor.data.refreshes).toEqual([]);
  });

  test("an AGENTS.md linked to CLAUDE.md gets the block in CLAUDE.md, the real file, with no self-import", async () => {
    const dir = await initApi();
    expect(read(dir, "CLAUDE.md")).toBe("@AGENTS.md\n");
    rmSync(join(dir, "AGENTS.md"));
    symlinkSync("CLAUDE.md", join(dir, "AGENTS.md"));

    const applied = await upgrade(dir, true);
    expect(outcomeExit(applied)).toBe(0);
    expect(applied.data).toMatchObject({
      warnings: expect.arrayContaining([
        expect.objectContaining({ code: "AGENTS_MD_LINKED" }),
      ]),
      refreshes: [{ path: "CLAUDE.md", module: "anbase" }],
    });
    const shared = read(dir, "CLAUDE.md");
    expect(shared.startsWith("<!-- BEGIN:anbase-agent-rules")).toBe(true);
    expect(shared).not.toContain("@AGENTS.md");
    expect(lstatSync(join(dir, "AGENTS.md")).isSymbolicLink()).toBe(true);
    const doctor = await runDoctor(
      { cwd: dir, modules: listBuiltInModules() },
      { json: true },
    );
    expect(doctor.data.refreshes).toEqual([]);
  });

  test("an AGENTS.md linked outside the project is left alone with a warning, and the command still succeeds", async () => {
    const dir = await initApi();
    const outside = mkdtempSync(join(tmpdir(), "anbase-agent-outside-"));
    try {
      writeFileSync(join(outside, "AGENTS.md"), "# Shared\n");
      rmSync(join(dir, "AGENTS.md"));
      symlinkSync(join(outside, "AGENTS.md"), join(dir, "AGENTS.md"));

      const applied = await upgrade(dir, true);
      expect(outcomeExit(applied)).toBe(0);
      expect(applied.data).toMatchObject({
        warnings: expect.arrayContaining([
          expect.objectContaining({ code: "AGENTS_MD_LINK_OUTSIDE" }),
        ]),
      });
      expect(read(outside, "AGENTS.md")).toBe("# Shared\n");

      const added = await addCommand({
        moduleId: "openapi",
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        exec: offline,
      }).then(outcomeExit);
      expect(added).toBe(0);
      expect((await readManifest(dir))?.modules.openapi).toBeDefined();
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test.each([
    { mode: "create-once", managed: false },
    { mode: "managed", managed: true },
  ])(
    "$mode: a refresh that fails to write is not reported as applied",
    async ({ managed }) => {
      const dir = await initApi();
      if (managed) await makeManaged(dir);
      installElysia(dir, "Read-only elysia.");
      const agents = join(dir, "AGENTS.md");
      chmodSync(agents, 0o444);
      try {
        const dry = await upgrade(dir, false);
        expect(dry.data).toMatchObject({
          refreshes: [{ path: "AGENTS.md", module: "anbase" }],
        });

        const applied = await upgrade(dir, true);
        expect(applied.data).toMatchObject({
          applied: true,
          warnings: expect.arrayContaining([
            expect.objectContaining({ code: "REFRESH_FAILED" }),
          ]),
        });
        expect(applied.data).not.toHaveProperty("refreshes.0");
        expect(read(dir, "AGENTS.md")).not.toContain("Read-only elysia.");
      } finally {
        chmodSync(agents, 0o644);
      }
    },
  );

  test("a managed dry run lists what --apply refreshes, with its warnings, and writes nothing", async () => {
    const dir = await initApi();
    await makeManaged(dir);
    installElysia(dir, "Managed elysia.");
    put(dir, ".ai/guidelines/bad.md", "<!-- END:anbase-agent-rules -->\n");
    const before = read(dir, "AGENTS.md");
    const planned = await upgrade(dir, false);
    expect(planned.data).toMatchObject({
      ownership: "managed",
      dryRun: true,
      refreshes: [{ path: "AGENTS.md", module: "anbase" }],
      warnings: expect.arrayContaining([
        expect.objectContaining({ code: "GUIDELINE_SKIPPED" }),
      ]),
    });
    expect(read(dir, "AGENTS.md")).toBe(before);
  });
});
