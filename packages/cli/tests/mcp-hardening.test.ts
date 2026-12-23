import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { OPTION_TERMINATOR } from "../src/argv";
import { CliError } from "../src/contract/cli-error";
import { CLI_COMMAND } from "../src/contract/commands";
import { listModules } from "../src/discovery";
import { CONFIRMATION_REFUSAL } from "../src/mcp/confirm";
import type { EnvelopeDocument } from "../src/mcp/execute";
import { moduleOperations } from "../src/mcp/module-operations";
import { OPERATIONS } from "../src/mcp/operations";
import { DIRECTORY_KIND, operation } from "../src/mcp/operations/types";
import { createProjectServer } from "../src/mcp/serve";
import { MCP_TOOL } from "../src/mcp/tool-names";
import {
  call,
  clientFor,
  moduleWith,
  PLAN,
  recordingRun,
  settingsFor,
} from "./support/mcp-client";

const INJECTED = "--apply";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "anbase-mcp-hardening-"));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("no argument can pass for a flag", () => {
  const NAME_FIELDS: readonly [string, Record<string, unknown>][] = [
    [MCP_TOOL.planUpgrade, { modules: [INJECTED] }],
    [MCP_TOOL.listModules, { moduleIds: ["--cwd", "node_modules"] }],
    [MCP_TOOL.planAdd, { module: INJECTED }],
    [MCP_TOOL.planAdd, { module: "cache", pin: [INJECTED] }],
    [MCP_TOOL.planRemove, { module: INJECTED }],
    [MCP_TOOL.planInit, { appName: INJECTED, preset: "empty" }],
    [MCP_TOOL.planInit, { appName: "app", preset: "empty", scope: "@-x" }],
    [MCP_TOOL.planEject, { package: INJECTED }],
    [MCP_TOOL.planUpstream, { package: INJECTED }],
    [MCP_TOOL.planReattach, { package: INJECTED }],
  ];

  test.each(NAME_FIELDS)(
    "%s refuses a name starting with a dash before anything runs",
    async (tool, args) => {
      const { runs, run } = recordingRun();
      const client = await clientFor(settingsFor(root, {}, true), { run });
      const result = await call(client, tool, args);
      expect(result.isError).toBe(true);
      expect(runs).toEqual([]);
    },
  );

  test("a scope and a scoped package name still pass", async () => {
    const { runs, run } = recordingRun();
    const client = await clientFor(settingsFor(root), { run });
    await call(client, MCP_TOOL.planInit, {
      appName: "@acme/app",
      preset: "empty",
      scope: "@acme",
    });
    expect(runs[0]).toContain("--scope=@acme");
    expect(runs[0]?.at(-1)).toBe("@acme/app");
  });

  test("positionals follow `--`, after every flag the server adds", async () => {
    const { runs, run } = recordingRun();
    const client = await clientFor(settingsFor(root), { run });
    await call(client, MCP_TOOL.planUpgrade, { modules: ["db"] });
    const argv = runs[0] ?? [];
    const terminator = argv.indexOf(OPTION_TERMINATOR);
    expect(argv.slice(terminator + 1)).toEqual(["db"]);
    expect(argv.indexOf("--apply")).toBe(-1);
    expect(argv.findIndex((token) => token.startsWith("--cwd="))).toBeLessThan(
      terminator,
    );
  });
});

describe("one call at a time", () => {
  test("a second call waits until the first has re-planned and applied", async () => {
    const events: string[] = [];
    const run = async (argv: readonly string[]): Promise<EnvelopeDocument> => {
      const kind = argv.includes("--dry-run") ? "plan" : "apply";
      const id = argv.at(-1);
      events.push(`${kind}:${id}:start`);
      await Bun.sleep(5);
      events.push(`${kind}:${id}:end`);
      if (kind === "plan") return PLAN;
      return { v: 1, ok: true, command: CLI_COMMAND.remove, data: {} };
    };
    const client = await clientFor(settingsFor(root), { run });
    const firstA = await call(client, MCP_TOOL.remove, { module: "cache" });
    const firstB = await call(client, MCP_TOOL.remove, { module: "db" });
    events.length = 0;
    await Promise.all([
      call(
        client,
        MCP_TOOL.remove,
        firstA.structured.error?.next?.[0]?.arguments ?? {},
      ),
      call(
        client,
        MCP_TOOL.remove,
        firstB.structured.error?.next?.[0]?.arguments ?? {},
      ),
    ]);
    expect(events).toEqual([
      "plan:cache:start",
      "plan:cache:end",
      "apply:cache:start",
      "apply:cache:end",
      "plan:db:start",
      "plan:db:end",
      "apply:db:start",
      "apply:db:end",
    ]);
  });
});

describe("tokens", () => {
  test("a token applies once; the second use is refused with reason reused", async () => {
    const { runs, run } = recordingRun();
    const client = await clientFor(settingsFor(root), { run });
    const first = await call(client, MCP_TOOL.remove, { module: "cache" });
    const confirmed = first.structured.error?.next?.[0]?.arguments ?? {};
    expect((await call(client, MCP_TOOL.remove, confirmed)).isError).toBe(
      false,
    );
    const replay = await call(client, MCP_TOOL.remove, confirmed);
    expect(replay.structured.error?.code).toBe("CONFIRMATION_INVALID");
    expect(replay.structured.error?.reason).toBe(CONFIRMATION_REFUSAL.reused);
    expect(runs.filter((argv) => argv.includes("--yes"))).toHaveLength(1);
  });

  test("a refused token says why", async () => {
    const { run } = recordingRun();
    const client = await clientFor(settingsFor(root), { run });
    const result = await call(client, MCP_TOOL.remove, {
      module: "cache",
      confirm: "nonsense",
    });
    expect(result.structured.error?.reason).toBe(
      CONFIRMATION_REFUSAL.malformed,
    );
  });
});

describe("confirmation policy", () => {
  test("never: a destructive tool applies without a token", async () => {
    const { runs, run } = recordingRun();
    const client = await clientFor(
      settingsFor(root, { ANBASE_MCP_CONFIRM: "never" }),
      { run },
    );
    const result = await call(client, MCP_TOOL.remove, { module: "cache" });
    expect(result.isError).toBe(false);
    expect(runs).toHaveLength(1);
  });

  test("always: even a built-in add needs a token", async () => {
    const { run } = recordingRun();
    const client = await clientFor(
      settingsFor(root, { ANBASE_MCP_CONFIRM: "always" }),
      { run },
    );
    const result = await call(client, MCP_TOOL.add, { module: "cache" });
    expect(result.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
  });
});

describe("a long-lived server sees project changes", () => {
  test("anbase.config.ts is imported again once it changes", async () => {
    const project = join(root, "config-reload");
    mkdirSync(project);
    const config = join(project, "anbase.config.ts");
    const source = (version: string) =>
      `export default { modules: [{ id: "extra", name: "extra", description: "x", category: "devops", version: "${version}", apply: async () => {} }] };\n`;
    writeFileSync(config, source("1.0.0"));
    utimesSync(config, new Date(1_000_000), new Date(1_000_000));
    const first = await listModules(project);
    writeFileSync(config, source("2.0.0"));
    utimesSync(config, new Date(2_000_000), new Date(2_000_000));
    const second = await listModules(project);
    const versionOf = (modules: typeof first) =>
      modules.find((module) => module.id === "extra")?.version;
    expect(versionOf(first)).toBe("1.0.0");
    expect(versionOf(second)).toBe("2.0.0");
  });
});

describe("the tool list is open", () => {
  const ping = operation({
    input: z.object({}),
    directory: DIRECTORY_KIND.optionalProject,
    argv: () => ({ command: [CLI_COMMAND.list], flags: [] }),
    read: {
      name: "ping_modules",
      title: "Ping",
      description: "Lists",
      flags: [],
    },
  });

  test("an operations option replaces the served tools", async () => {
    const client = await clientFor(settingsFor(root), {}, [ping]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["ping_modules"]);
  });

  test("modules add operations under mcpOperations; a malformed entry is reported and left out", () => {
    const invalid: string[] = [];
    const found = moduleOperations(
      [moduleWith("a", [ping, { read: {} }]), moduleWith("b", undefined)],
      [],
      { invalid: (id) => invalid.push(id), duplicate: () => {} },
    );
    expect(found.map((op) => op.read.name)).toEqual([ping.read.name]);
    expect(invalid).toEqual(["a"]);
  });

  test("ANBASE_MCP_TOOLS naming a tool the server does not serve stops it with INVALID_CONFIG", () => {
    const settings = settingsFor(root, { ANBASE_MCP_TOOLS: "doctr" });
    expect(() =>
      createProjectServer(settings, { operations: OPERATIONS }),
    ).toThrow(CliError);
    try {
      createProjectServer(settings);
    } catch (error) {
      expect((error as CliError).code).toBe("INVALID_CONFIG");
      expect((error as CliError).message).toContain(MCP_TOOL.doctor);
    }
  });
});
