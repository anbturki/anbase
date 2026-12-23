import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LAUNCHER = join(
  import.meta.dir,
  "../../../plugins/anbase-kit/mcp/anbase-mcp.ts",
);
const RAN = "fake-anbase-mcp";
const CLI_VERSION = "0.45.0";

let root: string;

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-mcp-launcher-")));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** An installed @anbase/cli whose bin only says it ran. */
function installFakeCli(dir: string): void {
  const cli = join(dir, "node_modules/@anbase/cli");
  mkdirSync(cli, { recursive: true });
  writeFileSync(
    join(cli, "package.json"),
    JSON.stringify({
      name: "@anbase/cli",
      version: CLI_VERSION,
      bin: { anbase: "cli.js" },
      exports: { "./mcp": "./mcp.js" },
    }),
  );
  writeFileSync(
    join(cli, "cli.js"),
    `process.stderr.write(${JSON.stringify(RAN)} + " " + process.argv.slice(2).join(" ") + "\\n");\n`,
  );
}

async function launch(env: Record<string, string>) {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    const ours = key.startsWith("ANBASE_MCP_") || key.startsWith("CLAUDE_");
    if (value !== undefined && !ours) clean[key] = value;
  }
  const proc = Bun.spawn(["bun", LAUNCHER], {
    env: { ...clean, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

describe("anbase-mcp launcher", () => {
  test("by default it never runs the project's own install", async () => {
    const project = join(root, "default");
    installFakeCli(project);
    const run = await launch({ ANBASE_MCP_PROJECT_DIR: project });
    expect(run.exit).toBe(1);
    expect(run.stderr).not.toContain(RAN);
    expect(run.stderr).toContain("tried plugin-data");
    expect(run.stdout).toBe("");
  });

  test("the project source is opt-in, and runs the CLI the project installed", async () => {
    const project = join(root, "opt-in");
    installFakeCli(project);
    const run = await launch({
      ANBASE_MCP_PROJECT_DIR: project,
      ANBASE_MCP_SOURCES: "project",
    });
    expect(run.exit).toBe(0);
    expect(run.stderr).toContain(`${RAN} mcp`);
  });

  test("the project source looks in the project only, never a parent's node_modules", async () => {
    const parent = join(root, "parent");
    installFakeCli(parent);
    const project = join(parent, "child");
    mkdirSync(project, { recursive: true });
    const run = await launch({
      ANBASE_MCP_PROJECT_DIR: project,
      ANBASE_MCP_SOURCES: "project",
    });
    expect(run.exit).toBe(1);
    expect(run.stderr).not.toContain(RAN);
  });

  test("an unknown source, a plain-http remote registry, or a malformed token variable stops it", async () => {
    const bogus = await launch({ ANBASE_MCP_SOURCES: "project,bogus" });
    expect(bogus.stderr).toContain("valid: project, checkout, plugin-data");
    const plain = await launch({
      ANBASE_MCP_REGISTRY: "http://registry.example.com/",
    });
    expect(plain.stderr).toContain("must be an https URL");
    const token = await launch({
      ANBASE_MCP_REGISTRY: "https://registry.example.com/",
      ANBASE_MCP_REGISTRY_TOKEN_ENV: "not a variable",
    });
    expect(token.stderr).toContain("must be a variable name");
    expect([bogus.exit, plain.exit, token.exit]).toEqual([1, 1, 1]);
  });

  test("a fresh stamp for the requested version starts the installed copy without installing", async () => {
    const data = join(root, "plugin-data");
    const cliDir = join(data, "cli");
    installFakeCli(cliDir);
    writeFileSync(
      join(cliDir, ".installed.json"),
      JSON.stringify({
        spec: `@anbase/cli@^${CLI_VERSION}`,
        version: CLI_VERSION,
        checkedAt: Date.now(),
      }),
    );
    const run = await launch({
      CLAUDE_PLUGIN_DATA: data,
      ANBASE_MCP_PROJECT_DIR: root,
    });
    expect(run.exit).toBe(0);
    expect(run.stderr).toContain(`${RAN} mcp`);
  });
});
