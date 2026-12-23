import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger, createLogRing } from "@anbase/logger";
import { localhostAllowedHostnames } from "@modelcontextprotocol/server";
import { DEV_MCP_ENDPOINT_DEFAULTS } from "../src/defaults";
import {
  createRequestRecorder,
  DEV_TOOL_NAMES,
  type DevDatabase,
  type DevToolSources,
  devTools,
  packageScriptRunner,
  SCRIPT_MISSING_CODE,
} from "../src/dev";
import { createMcpEndpoint } from "../src/http";
import { capturingLogger, httpClient, textPayload } from "./endpoint-support";

const LOCAL = { id: "local" } as const;

async function clientFor(sources: DevToolSources, options = {}) {
  const endpoint = createMcpEndpoint({
    info: { name: "dev", version: "0.0.0" },
    authenticate: () => LOCAL,
    tools: () => devTools(sources, options),
    logger: capturingLogger().logger,
  });
  return httpClient(endpoint.fetch);
}

function structured(result: {
  structuredContent?: unknown;
}): Record<string, unknown> {
  const content = result.structuredContent;
  if (typeof content !== "object" || content === null)
    throw new Error("no structured content");
  return content as Record<string, unknown>;
}

const recordedTrace = {
  requestId: "r1",
  method: "GET",
  path: "/boom",
  route: "/boom",
  status: 500,
  startedAt: "2026-10-14T00:00:00.000Z",
  durationMs: 1.5,
  spans: [{ event: "handle", durationMs: 1, error: "kaboom" }],
  error: { name: "Error", message: "kaboom", event: "handle" },
};

describe("DEV_MCP_ENDPOINT_DEFAULTS", () => {
  test("its hosts are the MCP SDK's localhost names", () => {
    expect(localhostAllowedHostnames()).toEqual([
      ...DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts,
    ]);
  });
});

describe("devTools", () => {
  test("serves one tool per source given, every one read only", async () => {
    const client = await clientFor({
      logs: createLogRing({ forward: { write: () => {} } }),
      routes: { routes: () => [] },
    });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "list_routes",
      "recent_logs",
    ]);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  test("tools limits the set, and every name is known", async () => {
    const recorder = createRequestRecorder();
    expect(devTools({ requests: recorder }).map((tool) => tool.name)).toEqual([
      "recent_errors",
      "recent_traces",
    ]);
    expect(
      devTools({ requests: recorder }, { tools: ["recent_traces"] }).map(
        (tool) => tool.name,
      ),
    ).toEqual(["recent_traces"]);
    expect(DEV_TOOL_NAMES).toHaveLength(7);
  });

  test("recent_logs returns the ring's newest lines, filtered, and hints when nothing was logged", async () => {
    const ring = createLogRing({ forward: { write: () => {} } });
    const client = await clientFor({ logs: ring });
    const empty = structured(
      await client.callTool({ name: "recent_logs", arguments: {} }),
    );
    expect(empty.hint).toContain("createLogger's destination");

    const logger = createLogger({ name: "api", destination: ring.destination });
    logger.info({ requestId: "r1" }, "first");
    logger.error({ requestId: "r2" }, "second");
    const errors = structured(
      await client.callTool({
        name: "recent_logs",
        arguments: { minLevel: "error" },
      }),
    );
    expect((errors.lines as { msg: string }[]).map((line) => line.msg)).toEqual(
      ["second"],
    );
    expect(errors.written).toBe(2);
    expect(errors.hint).toBeUndefined();
    const byRequest = structured(
      await client.callTool({
        name: "recent_logs",
        arguments: { requestId: "r1", limit: 1 },
      }),
    );
    expect(
      (byRequest.lines as { msg: string }[]).map((line) => line.msg),
    ).toEqual(["first"]);
  });

  test("recent_logs refuses a limit over its maximum", async () => {
    const client = await clientFor(
      { logs: createLogRing({ forward: { write: () => {} } }) },
      { maxLogLimit: 5 },
    );
    const result = await client.callTool({
      name: "recent_logs",
      arguments: { limit: 6 },
    });
    expect(result.isError).toBe(true);
  });

  test("recent_errors and recent_traces read the recorder", async () => {
    const recorder = createRequestRecorder();
    recorder.record({
      ...recordedTrace,
      path: "/ok",
      status: 200,
      error: undefined,
      spans: [],
    });
    recorder.record(recordedTrace);
    const client = await clientFor({ requests: recorder });
    const errors = structured(
      await client.callTool({ name: "recent_errors", arguments: {} }),
    );
    expect(errors.errors).toEqual([recordedTrace]);
    const traces = structured(
      await client.callTool({
        name: "recent_traces",
        arguments: { pathPrefix: "/ok" },
      }),
    );
    expect(
      (traces.traces as { path: string }[]).map((trace) => trace.path),
    ).toEqual(["/ok"]);
  });

  test("list_routes sorts by path then method", async () => {
    const client = await clientFor({
      routes: {
        routes: () => [
          { method: "POST", path: "/b" },
          { method: "GET", path: "/b" },
          { method: "GET", path: "/a" },
        ],
      },
    });
    const result = structured(
      await client.callTool({ name: "list_routes", arguments: {} }),
    );
    expect(result.routes).toEqual([
      { method: "GET", path: "/a" },
      { method: "GET", path: "/b" },
      { method: "POST", path: "/b" },
    ]);
  });

  test("query_db answers a refusal with its code and runs nothing", async () => {
    const ran: string[] = [];
    const database: DevDatabase = {
      transaction: (work) =>
        work(async (text) => {
          ran.push(text);
          return [];
        }),
    };
    const client = await clientFor({ database });
    const result = await client.callTool({
      name: "query_db",
      arguments: { sql: "DROP TABLE x" },
    });
    expect(result.isError).toBe(true);
    expect(textPayload(result)).toMatchObject({ code: "QUERY_REFUSED" });
    expect(ran).toEqual([]);
  });

  test("maxSqlLength and maxFilterLength bound the arguments", async () => {
    const database: DevDatabase = {
      transaction: (work) => work(async () => []),
    };
    const client = await clientFor(
      { database, requests: createRequestRecorder() },
      { maxSqlLength: 10, maxFilterLength: 3 },
    );
    const long = await client.callTool({
      name: "query_db",
      arguments: { sql: "SELECT 1 + 1 + 1" },
    });
    expect(long.isError).toBe(true);
    const filter = await client.callTool({
      name: "recent_traces",
      arguments: { pathPrefix: "/abcd" },
    });
    expect(filter.isError).toBe(true);
    const fits = await client.callTool({
      name: "recent_traces",
      arguments: { pathPrefix: "/ab" },
    });
    expect(fits.isError).toBeFalsy();
  });

  test("query_db passes readRole, readKeywords and the refused lists to the guard", async () => {
    const ran: string[] = [];
    const database: DevDatabase = {
      transaction: (work) =>
        work(async (text) => {
          ran.push(text);
          if (text.includes(";"))
            throw Object.assign(new Error("multiple"), { code: "42601" });
          if (text.startsWith("SHOW")) return [{ transaction_read_only: "on" }];
          if (text.includes("pg_has_role")) {
            return [
              {
                superuser: false,
                replication: false,
                can_read: true,
                risky: false,
              },
            ];
          }
          return [];
        }),
    };
    const client = await clientFor(
      { database },
      {
        readRole: "app_reader",
        readKeywords: ["select"],
        refusedRelations: ["secrets"],
      },
    );
    await client.callTool({ name: "query_db", arguments: { sql: "SELECT 1" } });
    expect(ran).toContain('SET LOCAL ROLE "app_reader"');
    const show = await client.callTool({
      name: "query_db",
      arguments: { sql: "SHOW x" },
    });
    expect(textPayload(show)).toMatchObject({ code: "QUERY_REFUSED" });
    const secret = await client.callTool({
      name: "query_db",
      arguments: { sql: "SELECT * FROM secrets" },
    });
    expect(textPayload(secret)).toMatchObject({ code: "QUERY_REFUSED" });
  });

  test("query_db returns JSON-safe rows, capped at queryMaxRows", async () => {
    const database: DevDatabase = {
      transaction: (work) =>
        work(async (text) => {
          if (text.includes(";"))
            throw Object.assign(new Error("multiple"), { code: "42601" });
          if (text.startsWith("SHOW")) {
            return [{ transaction_read_only: "on", is_superuser: "off" }];
          }
          if (text.includes("pg_has_role")) {
            return [
              {
                superuser: false,
                replication: false,
                can_read: false,
                risky: false,
              },
            ];
          }
          if (text.includes("pg_advisory_unlock_all")) return [];
          return [
            {
              id: 1n,
              at: new Date("2026-01-02T03:04:05Z"),
              bytes: new Uint8Array([1, 255]),
            },
            { id: 2n, at: null, bytes: null },
          ];
        }),
    };
    const client = await clientFor({ database }, { queryMaxRows: 1 });
    const result = structured(
      await client.callTool({
        name: "query_db",
        arguments: { sql: "SELECT * FROM t" },
      }),
    );
    expect(result).toEqual({
      columns: ["id", "at", "bytes"],
      rows: [{ id: "1", at: "2026-01-02T03:04:05.000Z", bytes: "\\x01ff" }],
      rowCount: 1,
      truncated: true,
    });
  });
});

describe("packageScriptRunner and typecheck", () => {
  function projectWith(scripts: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "anbase-dev-script-"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "p", scripts }),
    );
    return dir;
  }

  test("runs the named script with the command given, reporting exit code and output", async () => {
    const dir = projectWith({
      typecheck:
        "echo checking && echo 'src/a.ts(1,1): error TS2322' && exit 2",
    });
    try {
      const client = await clientFor({
        typecheck: packageScriptRunner({
          dirs: [join(dir, "missing"), dir],
          command: ["bun", "run"],
        }),
      });
      const result = structured(
        await client.callTool({ name: "typecheck", arguments: {} }),
      );
      expect(result.ok).toBe(false);
      expect(result.exitCode).toBe(2);
      expect(result.command).toEqual(["bun", "run", "typecheck"]);
      expect(result.cwd).toBe(dir);
      expect(result.output).toContain("error TS2322");
      expect(result.timedOut).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a passing script is ok; output is cut to its last characters", async () => {
    const dir = projectWith({ check: "echo 0123456789" });
    try {
      const runner = packageScriptRunner({
        dirs: [dir],
        script: "check",
        maxOutput: 4,
      });
      const result = await runner.run();
      expect(result.exitCode).toBe(0);
      expect(result.output).toBe("789\n");
      expect(result.truncated).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a script that runs too long is stopped", async () => {
    const dir = projectWith({ typecheck: "sleep 5" });
    try {
      const result = await packageScriptRunner({
        dirs: [dir],
        timeoutMs: 200,
      }).run();
      expect(result.timedOut).toBe(true);
      expect(result.durationMs).toBeLessThan(4_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a script that ignores SIGTERM is killed after the grace period", async () => {
    const dir = projectWith({ typecheck: "trap '' TERM; sleep 30" });
    try {
      const started = performance.now();
      const result = await packageScriptRunner({
        dirs: [dir],
        timeoutMs: 200,
        killGraceMs: 300,
      }).run();
      expect(result.timedOut).toBe(true);
      expect(performance.now() - started).toBeLessThan(5_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a script that exits while a child it started holds its output still settles", async () => {
    const dir = projectWith({ typecheck: "(sleep 30 &) ; echo done" });
    try {
      const started = performance.now();
      const result = await packageScriptRunner({
        dirs: [dir],
        exitSettleMs: 100,
      }).run();
      expect(result.exitCode).toBe(0);
      expect(result.output).toContain("done");
      expect(performance.now() - started).toBeLessThan(5_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a missing script is refused with SCRIPT_MISSING, naming the scripts there are", async () => {
    const dir = projectWith({ lint: "biome check" });
    try {
      const client = await clientFor({
        typecheck: packageScriptRunner({ dirs: [dir] }),
      });
      const result = await client.callTool({
        name: "typecheck",
        arguments: {},
      });
      expect(result.isError).toBe(true);
      const payload = textPayload(result) as { code: string; error: string };
      expect(payload.code).toBe(SCRIPT_MISSING_CODE);
      expect(payload.error).toContain(`(${dir}: lint)`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("two calls during one run share it", async () => {
    const dir = projectWith({ typecheck: "sleep 0.2 && echo $$" });
    try {
      const runner = packageScriptRunner({ dirs: [dir] });
      const [first, second] = await Promise.all([runner.run(), runner.run()]);
      expect(second).toBe(first);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
