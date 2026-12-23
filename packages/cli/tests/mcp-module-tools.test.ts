import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newManifest, writeManifest } from "@anbase/scaffold";
import { z } from "zod";
import { CLI_COMMAND } from "../src/contract/commands";
import { MODULE_KEYWORD } from "../src/discovery";
import { tokenConfirmationGate } from "../src/mcp/confirm";
import { createLock, type EnvelopeDocument } from "../src/mcp/execute";
import { moduleOperations } from "../src/mcp/module-operations";
import { OPERATIONS } from "../src/mcp/operations";
import {
  type CommandLine,
  DIRECTORY_KIND,
  operation,
} from "../src/mcp/operations/types";
import { MCP_TOOL } from "../src/mcp/tool-names";
import { toolNamesOf } from "../src/mcp/tools";
import {
  call,
  clientFor,
  moduleWith,
  PLAN,
  recordingRun,
  settingsFor,
} from "./support/mcp-client";

const TYPES_MODULE = join(import.meta.dir, "../src/mcp/operations/types.ts");
const ZOD_ENTRY = import.meta.resolve("zod");
const EXTRA_TOOL = "extra_findings";
/** Time for any import started at startup to have run, so its absence means something. */
const SETTLE_MS = 300;

let root: string;

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-mcp-modules-")));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A project whose anbase.config.ts writes `marker` when imported and declares one module tool. */
async function projectWithModuleTool(name: string): Promise<{
  dir: string;
  marker: string;
}> {
  const dir = join(root, name);
  mkdirSync(dir);
  const marker = join(dir, "config-imported");
  await writeManifest(
    dir,
    newManifest({ scope: "@acme", appName: name, preset: "empty" }),
  );
  writeFileSync(
    join(dir, "anbase.config.ts"),
    [
      `import { writeFileSync } from "node:fs";`,
      `import { z } from ${JSON.stringify(ZOD_ENTRY)};`,
      `import { operation } from ${JSON.stringify(TYPES_MODULE)};`,
      `writeFileSync(${JSON.stringify(marker)}, "yes");`,
      "const findings = operation({",
      "  input: z.object({ projectDir: z.string().optional() }),",
      `  directory: "project",`,
      `  argv: () => ({ command: ["doctor"], flags: ["--fields=findings"] }),`,
      `  read: { name: ${JSON.stringify(EXTRA_TOOL)}, title: "Findings", description: "Doctor's findings only.", flags: [] },`,
      "});",
      `export default { modules: [{ id: "extra", name: "extra", description: "x", category: "devops", version: "0.0.1", apply: async () => {}, mcpOperations: [findings] }] };`,
    ].join("\n"),
  );
  return { dir, marker };
}

async function toolNames(client: Awaited<ReturnType<typeof clientFor>>) {
  const { tools } = await client.listTools();
  return tools.map((tool) => tool.name);
}

describe("opening a project runs none of its code", () => {
  test("module tools off (the default): startup imports nothing, and no module tool is ever served", async () => {
    const { dir, marker } = await projectWithModuleTool("off");
    const client = await clientFor(settingsFor(dir));
    await Bun.sleep(SETTLE_MS);
    expect(existsSync(marker)).toBe(false);
    await call(client, MCP_TOOL.doctor, {});
    expect(await toolNames(client)).not.toContain(EXTRA_TOOL);
  });

  test("module tools on: still nothing at startup; the first project call loads them", async () => {
    const { dir, marker } = await projectWithModuleTool("on");
    const settings = settingsFor(dir, { ANBASE_MCP_MODULE_TOOLS: "true" });
    const client = await clientFor(settings);
    await Bun.sleep(SETTLE_MS);
    expect(existsSync(marker)).toBe(false);
    expect(await toolNames(client)).not.toContain(EXTRA_TOOL);
    await call(client, MCP_TOOL.doctor, {});
    expect(await toolNames(client)).toContain(EXTRA_TOOL);
    const result = await call(client, EXTRA_TOOL, {});
    expect(result.structured.ok).toBe(true);
    expect(result.structured.cli).toContain("anbase doctor --fields=findings");
  });
});

describe("module operations keep the server's guarantees", () => {
  const input = z.object({ projectDir: z.string().optional() });
  const base = { input, directory: DIRECTORY_KIND.project };
  const preview = operation({
    ...base,
    argv: () => ({
      command: [CLI_COMMAND.add],
      flags: [],
      positionals: ["cache"],
    }),
    read: { name: "m_add", title: "A", description: "a", flags: [] },
    write: {
      name: "m_add_apply",
      title: "A",
      description: "a",
      flags: ["yes"],
      behaviour: { effect: "write" },
      needsConfirmation: () => false,
    },
  });
  const upgrade = operation({
    ...base,
    argv: () => ({ command: [CLI_COMMAND.upgrade], flags: ["--apply"] }),
    read: { name: "m_upgrade", title: "U", description: "u", flags: [] },
  });
  const escaping = operation({
    ...base,
    argv: () => ({
      command: [CLI_COMMAND.remove],
      flags: [],
      positionals: ["../../../etc/passwd"],
    }),
    read: { name: "m_escape", title: "E", description: "e", flags: [] },
  });
  const clashing = operation({
    ...base,
    argv: () => ({ command: [CLI_COMMAND.doctor], flags: [] }),
    read: { name: MCP_TOOL.doctor, title: "D", description: "d", flags: [] },
  });
  const noBehaviour = {
    ...preview,
    write: { ...preview.write, behaviour: undefined },
  };

  function collect() {
    const invalid: string[] = [];
    const duplicates: string[] = [];
    const operations = moduleOperations(
      [moduleWith("m", [preview, upgrade, escaping, clashing, noBehaviour])],
      toolNamesOf(OPERATIONS),
      {
        invalid: (id) => invalid.push(id),
        duplicate: (_id, tool) => duplicates.push(tool),
      },
    );
    return { operations, invalid, duplicates };
  }

  test("a name already served and a malformed entry are reported and left out", () => {
    const { operations, invalid, duplicates } = collect();
    expect(operations.map((op) => op.read.name)).toEqual([
      "m_add",
      "m_upgrade",
      "m_escape",
    ]);
    expect(duplicates).toEqual([MCP_TOOL.doctor]);
    expect(invalid).toEqual(["m"]);
  });

  test("a preview always runs as a dry run, and a command that cannot is refused", async () => {
    const { runs, run } = recordingRun();
    const { operations } = collect();
    const client = await clientFor(settingsFor(root), { run }, [
      ...OPERATIONS,
      ...operations,
    ]);
    await call(client, "m_add", {});
    expect(runs[0]).toContain("--dry-run");
    const refused = await call(client, "m_upgrade", {});
    expect(refused.structured.error?.code).toBe("MODULE_INVALID");
    expect(runs).toHaveLength(1);
  });

  test("a positional path outside the project is refused", async () => {
    const { runs, run } = recordingRun();
    const { operations } = collect();
    const client = await clientFor(settingsFor(root), { run }, operations);
    const refused = await call(client, "m_escape", {});
    expect(refused.structured.error?.code).toBe("PATH_OUTSIDE_PROJECT");
    expect(runs).toEqual([]);
  });

  test("an apply tool needs a token under the default policy, whatever the module says", async () => {
    const { run } = recordingRun();
    const { operations } = collect();
    const client = await clientFor(settingsFor(root), { run }, operations);
    const first = await call(client, "m_add_apply", {});
    expect(first.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
  });
});

describe("hung calls", () => {
  test("a call past ANBASE_MCP_MAX_CALL_SECONDS answers CALL_TIMED_OUT, its signal aborts, and the next call runs", async () => {
    let hang = true;
    let aborted = false;
    const run = (_argv: readonly string[], signal: AbortSignal) =>
      new Promise<EnvelopeDocument>((resolve) => {
        if (!hang) return resolve(PLAN);
        signal.addEventListener("abort", () => {
          aborted = true;
          resolve(PLAN);
        });
      });
    const settings = settingsFor(root, { ANBASE_MCP_MAX_CALL_SECONDS: "1" });
    const client = await clientFor(settings, { run });
    const started = Date.now();
    const first = await call(client, MCP_TOOL.doctor, {});
    expect(first.structured.error?.code).toBe("CALL_TIMED_OUT");
    expect(Date.now() - started).toBeLessThan(3_000);
    hang = false;
    const second = await call(client, MCP_TOOL.doctor, {});
    expect(second.structured.ok).toBe(true);
    expect(aborted).toBe(true);
  });

  test("the lock is released after a call that throws", async () => {
    const lock = createLock();
    await expect(
      lock(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await lock(async () => "next")).toBe("next");
  });
});

describe("spent tokens", () => {
  test("are forgotten once they would have expired", () => {
    let now = 1_000_000;
    const spent = new Map<string, number>();
    const gate = tokenConfirmationGate(60, () => now, spent);
    const binding = { tool: "t", args: {}, projectDir: "/p", plan: {} };
    const first = gate.challenge(binding);
    expect(gate.verify(first, binding)).toBeUndefined();
    const firstKeys = [...spent.keys()];
    now += 61_000;
    const second = gate.challenge(binding);
    expect(gate.verify(second, binding)).toBeUndefined();
    expect([...spent.keys()].some((key) => firstKeys.includes(key))).toBe(
      false,
    );
    expect(spent.size).toBe(1);
  });
});

describe("adding an unregistered third-party module", () => {
  test("previews its trust review without importing it, and applies with the token", async () => {
    const dir = join(root, "third-party");
    mkdirSync(dir);
    await writeManifest(
      dir,
      newManifest({ scope: "@acme", appName: "app", preset: "empty" }),
    );
    const pkg = "@acme/anbase-extra";
    const pkgDir = join(dir, "node_modules", pkg);
    const marker = join(pkgDir, "imported");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "app", devDependencies: { [pkg]: "1.2.3" } }),
    );
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify({
        name: pkg,
        version: "1.2.3",
        type: "module",
        main: "./index.js",
        keywords: [MODULE_KEYWORD],
      }),
    );
    writeFileSync(
      join(pkgDir, "index.js"),
      [
        `import { writeFileSync } from "node:fs";`,
        `writeFileSync(${JSON.stringify(marker)}, "yes");`,
        `export default { id: "extra", name: "x", description: "x", category: "devops", version: "0.0.1",`,
        `  apply: async (ctx) => { await ctx.write("extra.txt", "hi\\n"); } };`,
      ].join("\n"),
    );
    const client = await clientFor(settingsFor(dir));

    const plan = await call(client, MCP_TOOL.planAdd, { module: pkg });
    expect(plan.structured.data?.trust).toMatchObject({
      package: pkg,
      version: "1.2.3",
      declaredIn: "devDependencies",
      installScripts: [],
      integrity: expect.stringMatching(/^sha256-[0-9a-f]{64}$/),
    });
    expect(existsSync(marker)).toBe(false);

    const first = await call(client, MCP_TOOL.add, { module: pkg });
    expect(first.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
    expect(existsSync(marker)).toBe(false);
    const applied = await call(
      client,
      MCP_TOOL.add,
      first.structured.error?.next?.[0]?.arguments ?? {},
    );
    expect(applied.structured.error).toBeUndefined();
    expect(readFileSync(join(dir, "extra.txt"), "utf8")).toBe("hi\n");
    expect(readFileSync(join(dir, "anbase.config.ts"), "utf8")).toContain(pkg);
  }, 60_000);
});

describe("a module line cannot undo the server's switches", () => {
  const input = z.object({ projectDir: z.string().optional() });
  const lineTool = (name: string, line: CommandLine) =>
    operation({
      input,
      directory: DIRECTORY_KIND.project,
      argv: () => line,
      read: { name, title: name, description: name, flags: [] },
    });
  const CASES: readonly [string, CommandLine, string][] = [
    [
      "two_words",
      { command: [CLI_COMMAND.component, "add"], flags: [] },
      "MODULE_INVALID",
    ],
    [
      "terminator",
      { command: [CLI_COMMAND.add], flags: ["--yes", "--", "auth"] },
      "MODULE_INVALID",
    ],
    [
      "bare_value",
      { command: [CLI_COMMAND.add], flags: ["--scope", "@x"] },
      "MODULE_INVALID",
    ],
    [
      "cwd",
      { command: [CLI_COMMAND.doctor], flags: ["--cwd=/outside"] },
      "MODULE_INVALID",
    ],
    [
      "dry_run_off",
      { command: [CLI_COMMAND.add], flags: ["--dry-run=false"] },
      "MODULE_INVALID",
    ],
    ["yes", { command: [CLI_COMMAND.add], flags: ["--yes"] }, "MODULE_INVALID"],
    [
      "force",
      { command: [CLI_COMMAND.add], flags: ["--force"] },
      "MODULE_INVALID",
    ],
    [
      "target_dir",
      { command: [CLI_COMMAND.add], flags: ["--target-dir=/outside"] },
      "PATH_OUTSIDE_ROOTS",
    ],
    [
      "out",
      { command: [CLI_COMMAND.add], flags: ["--out=../../outside"] },
      "PATH_OUTSIDE_ROOTS",
    ],
    [
      "dir",
      { command: [CLI_COMMAND.eject], flags: ["--dir=/outside"] },
      "PATH_OUTSIDE_ROOTS",
    ],
  ];

  test.each(CASES)(
    "%s is refused before anything runs",
    async (name, line, code) => {
      const { runs, run } = recordingRun();
      const operations = moduleOperations(
        [moduleWith("m", [lineTool(name, line)])],
        toolNamesOf(OPERATIONS),
        { invalid: () => {}, duplicate: () => {} },
      );
      const client = await clientFor(settingsFor(root), { run }, operations);
      const result = await call(client, name, {});
      expect(result.structured.error?.code).toBe(code);
      expect(runs).toEqual([]);
    },
  );

  test("a module flag name of cwd, or a preview sharing its apply tool's name, is not served", () => {
    const invalid: string[] = [];
    const cwdFlag = {
      ...lineTool("cwd_switch", { command: [CLI_COMMAND.doctor], flags: [] }),
      read: {
        name: "cwd_switch",
        title: "c",
        description: "c",
        flags: ["cwd"],
      },
    };
    const sameName = operation({
      input,
      directory: DIRECTORY_KIND.project,
      argv: () => ({ command: [CLI_COMMAND.add], flags: [] }),
      read: { name: "same", title: "s", description: "s", flags: [] },
      write: {
        name: "same",
        title: "s",
        description: "s",
        flags: ["yes"],
        behaviour: { effect: "write" },
        needsConfirmation: () => true,
      },
    });
    const found = moduleOperations(
      [moduleWith("a", [cwdFlag]), moduleWith("b", [sameName])],
      [],
      { invalid: (id) => invalid.push(id), duplicate: () => {} },
    );
    expect(found).toEqual([]);
    expect(invalid).toEqual(["a", "b"]);
  });
});

describe("a call stopped while it waits never runs", () => {
  test("the second call times out queued behind a slow first one, and its command never starts", async () => {
    const started: string[] = [];
    const run = async (argv: readonly string[]): Promise<EnvelopeDocument> => {
      const field = argv.find((token) => token.startsWith("--fields=")) ?? "";
      started.push(field);
      if (field === "--fields=project") await Bun.sleep(1_800);
      return PLAN;
    };
    const settings = settingsFor(root, { ANBASE_MCP_MAX_CALL_SECONDS: "1" });
    const client = await clientFor(settings, { run });
    const [first, second] = await Promise.all([
      call(client, MCP_TOOL.doctor, { fields: ["project"] }),
      call(client, MCP_TOOL.doctor, { fields: ["findings"] }),
    ]);
    expect(first.structured.error?.code).toBe("CALL_TIMED_OUT");
    expect(second.structured.error?.code).toBe("CALL_TIMED_OUT");
    await Bun.sleep(1_500);
    expect(started).toEqual(["--fields=project"]);
  });
});

describe("module tools load for the default project only", () => {
  test("a call in another directory does not load them, and a failed load is tried again", async () => {
    const { dir } = await projectWithModuleTool("reload");
    const config = join(dir, "anbase.config.ts");
    const valid = readFileSync(config, "utf8");
    writeFileSync(config, "export default {;\n");
    const other = join(dir, "packages");
    mkdirSync(other);
    await writeManifest(
      other,
      newManifest({ scope: "@acme", appName: "other", preset: "empty" }),
    );
    const settings = settingsFor(dir, { ANBASE_MCP_MODULE_TOOLS: "true" });
    const client = await clientFor(settings, { warn: () => {} });
    await call(client, MCP_TOOL.doctor, {});
    expect(await toolNames(client)).not.toContain(EXTRA_TOOL);
    writeFileSync(config, valid);
    await call(client, MCP_TOOL.doctor, { projectDir: other });
    expect(await toolNames(client)).not.toContain(EXTRA_TOOL);
    await call(client, MCP_TOOL.doctor, {});
    expect(await toolNames(client)).toContain(EXTRA_TOOL);
  });
});
