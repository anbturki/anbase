import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_COMMAND } from "../src/contract/commands";
import type { EnvelopeDocument } from "../src/mcp/execute";
import { MCP_TOOL, MCP_TOOL_NAMES } from "../src/mcp/tool-names";
import { onlyEnvelope, runCli, treeOf } from "./support/json-cli";
import {
  call,
  clientFor,
  MODERN_REVISION,
  PLAN,
  recordingRun,
  settingsFor,
} from "./support/mcp-client";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "anbase-mcp-"));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("tool list", () => {
  test("serves a preview and an apply tool per operation, every hint set", async () => {
    const client = await clientFor(settingsFor(root));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      [...MCP_TOOL_NAMES].sort(),
    );
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect(byName.get(MCP_TOOL.planRemove)?.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(byName.get(MCP_TOOL.remove)?.annotations?.destructiveHint).toBe(
      true,
    );
    expect(byName.get(MCP_TOOL.planEject)?.annotations?.openWorldHint).toBe(
      true,
    );
    expect(byName.get(MCP_TOOL.upstream)?.annotations?.openWorldHint).toBe(
      true,
    );
    expect(
      byName.get(MCP_TOOL.planRemove)?.inputSchema.properties,
    ).not.toHaveProperty("confirm");
    expect(byName.get(MCP_TOOL.remove)?.inputSchema.properties).toHaveProperty(
      "confirm",
    );
    expect(
      byName.get(MCP_TOOL.doctor)?.outputSchema?.properties,
    ).toHaveProperty("ok");
  });

  test("--read-only serves only tools that change nothing", async () => {
    const client = await clientFor(settingsFor(root, {}, true));
    const { tools } = await client.listTools();
    expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(
      true,
    );
    expect(tools.map((tool) => tool.name)).not.toContain(MCP_TOOL.add);
    expect(tools.map((tool) => tool.name)).toContain(MCP_TOOL.planAdd);
  });

  test("ANBASE_MCP_TOOLS limits the list to the names it gives", async () => {
    const env = {
      ANBASE_MCP_TOOLS: `${MCP_TOOL.listModules},${MCP_TOOL.doctor}`,
    };
    const client = await clientFor(settingsFor(root, env));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      MCP_TOOL.listModules,
      MCP_TOOL.doctor,
    ]);
  });
});

describe("protocol", () => {
  test("serves MCP 2026-07-28 to a client that speaks it", async () => {
    const client = await clientFor(settingsFor(root));
    expect(client.getProtocolEra()).toBe("modern");
    expect(client.getNegotiatedProtocolVersion()).toBe(MODERN_REVISION);
  });

  test("still serves a 2025-era client, with the same tools and results", async () => {
    const modern = await clientFor(settingsFor(root));
    const legacy = await clientFor(settingsFor(root), {}, undefined, "legacy");
    expect(legacy.getProtocolEra()).toBe("legacy");
    const names = async (client: typeof modern) =>
      (await client.listTools()).tools.map((tool) => tool.name);
    expect(await names(legacy)).toEqual(await names(modern));
    const listed = await call(legacy, MCP_TOOL.listModules, {
      fields: ["id"],
      limit: 1,
    });
    expect(listed.structured.ok).toBe(true);
  });

  test("a cancelled call aborts the commands it started", async () => {
    const running = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<boolean>();
    const run = (_argv: readonly string[], signal: AbortSignal) =>
      new Promise<EnvelopeDocument>((done) => {
        running.resolve();
        signal.addEventListener("abort", () => {
          aborted.resolve(signal.aborted);
          done(PLAN);
        });
      });
    const client = await clientFor(settingsFor(root), { run });
    const controller = new AbortController();
    const pending = client.callTool(
      { name: MCP_TOOL.doctor, arguments: {} },
      { signal: controller.signal },
    );
    await running.promise;
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(await aborted.promise).toBe(true);
  });
});

describe("same result as the CLI", () => {
  test("list_modules returns `anbase list --json`, plus the command line", async () => {
    const client = await clientFor(settingsFor(root));
    const { isError, structured } = await call(client, MCP_TOOL.listModules, {
      moduleIds: ["auth"],
      fields: ["id", "requires"],
    });
    const cli = onlyEnvelope(
      await runCli(["list", "auth", "--fields", "id,requires", "--json"], root),
    );
    expect(isError).toBe(false);
    const { cli: line, ...envelope } = structured;
    const actual: Record<string, unknown> = envelope;
    expect(actual).toEqual(cli);
    expect(line).toBe("anbase list --fields=id,requires -- auth");
  });

  test("doctor outside a project fails with the CLI's code and next step", async () => {
    const empty = join(root, "not-a-project");
    mkdirSync(empty);
    const client = await clientFor(settingsFor(root));
    const { isError, structured } = await call(client, MCP_TOOL.doctor, {
      projectDir: empty,
    });
    expect(isError).toBe(true);
    expect(structured.error?.code).toBe("NOT_A_PROJECT");
    expect(structured.error?.next).toBeArray();
  });

  test("plan_init lists the files and writes nothing", async () => {
    const parent = join(root, "plans");
    mkdirSync(parent);
    const client = await clientFor(settingsFor(root));
    const before = treeOf(parent);
    const { isError, structured } = await call(client, MCP_TOOL.planInit, {
      appName: "demo",
      preset: "empty",
      parentDir: parent,
    });
    expect(isError).toBe(false);
    expect(structured.data?.dryRun).toBe(true);
    expect(structured.data?.files).toBeArray();
    expect(treeOf(parent)).toEqual(before);
  });
});

describe("paths stay inside the roots", () => {
  test("a project outside the roots is refused before anything runs", async () => {
    const inside = join(root, "inside");
    mkdirSync(inside);
    const runs: string[][] = [];
    const client = await clientFor(settingsFor(inside), {
      run: async (argv) => {
        runs.push([...argv]);
        return { v: 1, ok: true, data: {} };
      },
    });
    const { isError, structured } = await call(client, MCP_TOOL.doctor, {
      projectDir: root,
    });
    expect(isError).toBe(true);
    expect(structured.error?.code).toBe("PATH_OUTSIDE_ROOTS");
    expect(runs).toEqual([]);
  });

  test("a symlink inside the roots that leads out is refused", async () => {
    const inside = join(root, "linked");
    mkdirSync(inside);
    symlinkSync(tmpdir(), join(inside, "escape"));
    const client = await clientFor(settingsFor(inside));
    const { structured } = await call(client, MCP_TOOL.doctor, {
      projectDir: join(inside, "escape"),
    });
    expect(structured.error?.code).toBe("PATH_OUTSIDE_ROOTS");
  });

  test("a write path that climbs out of the project is refused", async () => {
    const client = await clientFor(settingsFor(root));
    const { structured } = await call(client, MCP_TOOL.planComponents, {
      components: ["sonner"],
      targetDir: "../elsewhere",
    });
    expect(structured.error?.code).toBe("PATH_OUTSIDE_PROJECT");
  });
});

describe("confirmation", () => {
  test("a destructive tool returns the plan and a token first, then applies only with it", async () => {
    const { runs, run } = recordingRun(() => PLAN);
    const client = await clientFor(settingsFor(root), { run });
    const first = await call(client, MCP_TOOL.remove, { module: "cache" });
    expect(first.isError).toBe(true);
    expect(first.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
    expect(first.structured.data).toEqual(PLAN.data);
    expect(runs.every((argv) => argv.includes("--dry-run"))).toBe(true);

    const next = first.structured.error?.next?.[0];
    expect(next?.tool).toBe(MCP_TOOL.remove);
    const applied = await call(client, MCP_TOOL.remove, next?.arguments ?? {});
    expect(applied.isError).toBe(false);
    expect(applied.structured.data).toEqual({ applied: true });
    expect(runs.at(-1)).toContain("--yes");
    expect(applied.structured.cli).toContain("anbase remove --yes --cwd=");
    expect(applied.structured.cli).toEndWith(" -- cache");
  });

  test("a token for other arguments is refused, and nothing is applied", async () => {
    const { runs, run } = recordingRun(() => PLAN);
    const client = await clientFor(settingsFor(root), { run });
    const first = await call(client, MCP_TOOL.remove, { module: "cache" });
    const token = first.structured.error?.next?.[0]?.arguments?.confirm;
    const second = await call(client, MCP_TOOL.remove, {
      module: "db",
      confirm: token,
    });
    expect(second.structured.error?.code).toBe("CONFIRMATION_INVALID");
    expect(runs.some((argv) => argv.includes("--yes"))).toBe(false);
  });

  test("a token is refused once the plan it was shown with has changed", async () => {
    let files = 1;
    const { runs, run } = recordingRun(() => ({
      ...PLAN,
      data: { count: files },
    }));
    const client = await clientFor(settingsFor(root), { run });
    const first = await call(client, MCP_TOOL.remove, { module: "cache" });
    files = 2;
    const second = await call(
      client,
      MCP_TOOL.remove,
      first.structured.error?.next?.[0]?.arguments ?? {},
    );
    expect(second.structured.error?.code).toBe("CONFIRMATION_INVALID");
    expect(runs.some((argv) => argv.includes("--yes"))).toBe(false);
  });

  test("a refused plan is returned as it is, with no token", async () => {
    const refused: EnvelopeDocument = {
      v: 1,
      ok: false,
      command: CLI_COMMAND.remove,
      error: { code: "UNKNOWN_MODULE", message: "Unknown module: nope" },
    };
    const { run } = recordingRun(() => refused);
    const client = await clientFor(settingsFor(root), { run });
    const { structured } = await call(client, MCP_TOOL.remove, {
      module: "nope",
    });
    expect(structured.error?.code).toBe("UNKNOWN_MODULE");
    expect(structured.error?.next).toBeUndefined();
  });

  test("add_module applies a built-in module without a token, and asks for one for a third-party package", async () => {
    const { runs, run } = recordingRun(() => PLAN);
    const client = await clientFor(settingsFor(root), { run });
    const builtIn = await call(client, MCP_TOOL.add, { module: "cache" });
    expect(builtIn.isError).toBe(false);
    expect(runs.at(-1)).toContain("--yes");
    const thirdParty = await call(client, MCP_TOOL.add, {
      module: "@acme/anbase-extra",
    });
    expect(thirdParty.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
  });
});
