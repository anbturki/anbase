import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Ctx,
  createCtx,
  type ExecResult,
  type Module,
  recordModule,
  run,
  staleRefreshes,
} from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import anbaseModule from "../src/modules/anbase";
import {
  AGENT_RULES_MARKERS,
  LEGACY_CLAUDE_SECTION,
} from "../src/modules/anbase/agent-rules";
import { MODULE_WARNING_CODE } from "../src/modules/warnings";

let dir: string;
let outside: string;
let commands: string[][];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-agent-files-"));
  put("package.json", '{ "name": "demo" }');
  outside = mkdtempSync(join(tmpdir(), "anbase-agent-outside-"));
  commands = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const recordExec = async (
  cmd: string,
  args: readonly string[],
): Promise<ExecResult> => {
  commands.push([cmd, ...args]);
  return { stdout: "", stderr: "", exitCode: 0 };
};

async function newCtx(): Promise<Ctx> {
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    exec: recordExec,
  });
}

function put(path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/** anbase requires base; these tests need none of what base writes. */
const stubBase: Module = {
  id: "base",
  name: "base",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply() {},
};

function lookup(id: string): Module | undefined {
  return modulesByIds([id])[0];
}

/** A workspace that declares `@anbase/db` and has it installed with its docs. */
function installDb(): void {
  put(
    "package.json",
    JSON.stringify({ name: "demo", workspaces: ["packages/*"] }),
  );
  put(
    "packages/db/package.json",
    JSON.stringify({
      name: "@demo/db",
      dependencies: { "@anbase/db": "^0.9.0" },
    }),
  );
  put(
    "packages/db/node_modules/@anbase/db/package.json",
    JSON.stringify({
      name: "@anbase/db",
      version: "0.9.2",
      description: "Drizzle conventions.",
    }),
  );
  put("packages/db/node_modules/@anbase/db/dist/docs/llms.txt", "# db\n");
}

async function applyAnbase(
  ctx: Ctx,
  answers: Record<string, unknown> = {},
): Promise<void> {
  await run(ctx, [stubBase, anbaseModule], { answers: { anbase: answers } });
}

async function read(ctx: Ctx, path: string): Promise<string> {
  return ctx.read(path);
}

describe("AGENTS.md block", () => {
  test("lists each installed package with its version-matched docs, and CLAUDE.md imports it", async () => {
    installDb();
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents.startsWith(AGENT_RULES_MARKERS.begin)).toBe(true);
    expect(agents).toContain(
      "- `@anbase/db` (packages/db): Drizzle conventions. Docs: `packages/db/node_modules/@anbase/db/dist/docs/llms.txt`.",
    );
    expect(agents.trimEnd().endsWith(AGENT_RULES_MARKERS.end)).toBe(true);
    expect(await read(ctx, "CLAUDE.md")).toBe("@AGENTS.md\n");
  });

  test("keeps the project's own text around the block and replaces only the block", async () => {
    installDb();
    put("AGENTS.md", "# Project rules\n\nUse tabs.\n");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const first = await read(ctx, "AGENTS.md");
    expect(first.startsWith("# Project rules\n\nUse tabs.\n\n<!-- BEGIN")).toBe(
      true,
    );

    put("AGENTS.md", `${first}\n## After\n`);
    put(
      "packages/db/node_modules/@anbase/db/package.json",
      JSON.stringify({
        name: "@anbase/db",
        version: "0.10.0",
        description: "Newer.",
      }),
    );
    expect(await staleRefreshes(ctx, lookup)).toEqual([
      { module: "anbase", path: "AGENTS.md" },
    ]);
    await run(ctx, [], { resolveModule: lookup });
    const second = await read(ctx, "AGENTS.md");
    expect(second).toContain("Newer.");
    expect(second).not.toContain("Drizzle conventions.");
    expect(second.endsWith("\n## After\n")).toBe(true);
    expect(await staleRefreshes(ctx, lookup)).toEqual([]);
  });

  test("a package not installed yet says so", async () => {
    installDb();
    rmSync(join(dir, "packages/db/node_modules"), { recursive: true });
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(await read(ctx, "AGENTS.md")).toContain(
      "- `@anbase/db` (packages/db): not installed yet; run `bun install`.",
    );
  });

  test("guidelines: a scope file replaces or drops a package line, other files are the project's own", async () => {
    installDb();
    put(
      ".ai/guidelines/@anbase/db.md",
      "- `@anbase/db`: always paginate with keyset.\n",
    );
    put(".ai/guidelines/style.md", "Name tables in the singular.\n");
    put(".ai/guidelines/nested/api.md", "Version routes under /v1.\n");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain("- `@anbase/db`: always paginate with keyset.");
    expect(agents).not.toContain("Drizzle conventions.");
    const own = agents.slice(agents.indexOf("### Project guidelines"));
    expect(own.indexOf("Version routes")).toBeLessThan(
      own.indexOf("Name tables"),
    );

    put(".ai/guidelines/@anbase/db.md", "");
    await run(ctx, [], { resolveModule: lookup });
    expect(await read(ctx, "AGENTS.md")).not.toContain("@anbase/db");
  });

  test("guidelines: anbase/intro.md and anbase/modules.md replace the block's own paragraphs", async () => {
    put(".ai/guidelines/anbase/intro.md", "Our framework intro.\n");
    put(".ai/guidelines/anbase/modules.md", "");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain("## anbase\n\nOur framework intro.");
    expect(agents).not.toContain("This project is built on");
    expect(agents).not.toContain("Change the project's modules");
    expect(agents).not.toContain("### Project guidelines");
  });

  test("a guideline holding a marker is left out with a warning", async () => {
    put(".ai/guidelines/bad.md", `${AGENT_RULES_MARKERS.end}\n`);
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(await read(ctx, "AGENTS.md")).not.toContain(
      "### Project guidelines",
    );
    expect(ctx.warnings.map((w) => w.code)).toContain(
      MODULE_WARNING_CODE.GUIDELINE_SKIPPED,
    );
  });

  test("guidelines: a symlinked directory is never entered, and a file linked outside the project is left out", async () => {
    mkdirSync(join(outside, "secrets"));
    writeFileSync(join(outside, "secrets", "leak.md"), "OUTSIDE-DIR-SECRET\n");
    writeFileSync(join(outside, "file.md"), "OUTSIDE-FILE-SECRET\n");
    put(".ai/guidelines/style.md", "Name tables in the singular.\n");
    mkdirSync(join(dir, ".ai/guidelines/nested"), { recursive: true });
    symlinkSync(join(outside, "secrets"), join(dir, ".ai/guidelines/dirlink"));
    symlinkSync(
      join(outside, "file.md"),
      join(dir, ".ai/guidelines/nested/filelink.md"),
    );
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain("Name tables in the singular.");
    expect(agents).not.toContain("OUTSIDE-DIR-SECRET");
    expect(agents).not.toContain("OUTSIDE-FILE-SECRET");
    expect(ctx.warnings.map((w) => w.message).join("\n")).toContain(
      "nested/filelink.md in the guidelines directory links outside it",
    );
  });

  test.each([
    { answer: "docs/ai", link: false },
    { answer: ".ai/guidelines", link: true },
  ])(
    "guidelines: guidelinesDir=$answer (a link: $link) reads a shared directory in place",
    async ({ answer, link }) => {
      put("docs/ai/style.md", "Shared docs rule.\n");
      if (link) {
        mkdirSync(join(dir, ".ai"));
        symlinkSync("../docs/ai", join(dir, ".ai/guidelines"));
      }
      const ctx = await newCtx();
      await applyAnbase(ctx, { guidelinesDir: answer });
      expect(await read(ctx, "AGENTS.md")).toContain("Shared docs rule.");
      expect(ctx.warnings.map((w) => w.code)).not.toContain(
        MODULE_WARNING_CODE.GUIDELINE_SKIPPED,
      );
    },
  );

  test("guidelines: a file linked to another file inside the guidelines directory is read from its real path", async () => {
    put(".ai/guidelines/team/rules.md", "Shared inside rule.\n");
    symlinkSync("team/rules.md", join(dir, ".ai/guidelines/shared.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents.split("Shared inside rule.")).toHaveLength(3);
    expect(ctx.warnings.map((w) => w.code)).not.toContain(
      MODULE_WARNING_CODE.GUIDELINE_SKIPPED,
    );
  });

  test("guidelines: a link to a project file outside the guidelines directory (.env, a shared doc) is left out with a warning", async () => {
    put(".env", "DATABASE_PASSWORD=ENV-SECRET\n");
    put("docs/shared-rules.md", "DOCS-OUTSIDE-GUIDELINES\n");
    mkdirSync(join(dir, ".ai/guidelines"), { recursive: true });
    symlinkSync("../../.env", join(dir, ".ai/guidelines/team.md"));
    symlinkSync(
      join(dir, "docs/shared-rules.md"),
      join(dir, ".ai/guidelines/shared.md"),
    );
    put(".ai/guidelines/style.md", "Name tables in the singular.\n");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain("Name tables in the singular.");
    expect(agents).not.toContain("ENV-SECRET");
    expect(agents).not.toContain("DOCS-OUTSIDE-GUIDELINES");
    const skipped = ctx.warnings
      .filter((w) => w.code === MODULE_WARNING_CODE.GUIDELINE_SKIPPED)
      .map((w) => w.message);
    expect(skipped).toHaveLength(2);
    expect(skipped.join("\n")).toContain("team.md");
  });

  test("guidelines: a guidelines directory that is itself a link out of the project is not read", async () => {
    writeFileSync(join(outside, "leak.md"), "OUTSIDE-GUIDELINES-DIR\n");
    mkdirSync(join(dir, ".ai"), { recursive: true });
    symlinkSync(outside, join(dir, ".ai/guidelines"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).not.toContain("OUTSIDE-GUIDELINES-DIR");
    expect(agents).not.toContain("### Project guidelines");
  });

  test("guidelines: anbase/footer.md and the heading files replace the block's own text", async () => {
    put(".ai/guidelines/anbase/footer.md", "Our own footer.\n");
    put(".ai/guidelines/anbase/heading.md", "## Framework\n");
    put(".ai/guidelines/anbase/guidelines-heading.md", "### House rules\n");
    put(".ai/guidelines/style.md", "Name tables in the singular.\n");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain("## Framework\n\nThis project is built on");
    expect(agents).not.toContain("## anbase\n");
    expect(agents).toContain("### House rules\n\nName tables in the singular.");
    expect(agents).toContain("Our own footer.\n\n<!-- END:anbase-agent-rules");
    expect(agents).not.toContain("keeps it current");
  });

  test("docsByScope and guidelineScopes other than the MCP defaults reach the block and the MCP server's env", async () => {
    put(
      "package.json",
      JSON.stringify({
        name: "demo",
        dependencies: { "@acme/kit": "^1.0.0" },
      }),
    );
    put(
      "node_modules/@acme/kit/package.json",
      JSON.stringify({ name: "@acme/kit", version: "1.2.0" }),
    );
    put("node_modules/@acme/kit/docs/index.txt", "# kit\n");
    const docsByScope = JSON.stringify({
      "@acme": { layout: { dir: "docs", index: "index.txt" } },
    });
    const ctx = await newCtx();
    await applyAnbase(ctx, {
      guidelineScopes: "@anbase,@acme",
      docsByScope,
    });
    expect(await read(ctx, "AGENTS.md")).toContain(
      "- `@acme/kit` (root): Docs: `node_modules/@acme/kit/docs/index.txt`.",
    );
    const env = JSON.parse(await read(ctx, ".claude/settings.json")).env;
    expect(env.ANBASE_MCP_DOCS_SCOPES).toBe("@anbase,@acme");
    expect(JSON.parse(env.ANBASE_MCP_DOCS_BY_SCOPE)).toEqual(
      JSON.parse(docsByScope),
    );
  });

  test("a docsByScope key outside guidelineScopes is refused", async () => {
    const ctx = await newCtx();
    await expect(
      applyAnbase(ctx, {
        docsByScope: JSON.stringify({ "@acme": { server: "acme-docs" } }),
      }),
    ).rejects.toThrow("does not list");
  });

  test("claude-md keeps a CLAUDE.md import the project wrote itself", async () => {
    put("CLAUDE.md", "@AGENTS.md\n\n# Mine\n");
    const ctx = await newCtx();
    await applyAnbase(ctx, { agentInstructions: "claude-md" });
    expect(await read(ctx, "CLAUDE.md")).toStartWith("@AGENTS.md\n\n# Mine\n");
  });

  test("guidelinesDir empty reads no guidelines", async () => {
    put(".ai/guidelines/style.md", "Name tables in the singular.\n");
    const ctx = await newCtx();
    await applyAnbase(ctx, { guidelinesDir: "" });
    expect(await read(ctx, "AGENTS.md")).not.toContain("Name tables");
  });

  test("the CLAUDE.md section anbase 0.1.0 wrote moves into AGENTS.md; the project's own CLAUDE.md text stays", async () => {
    put("CLAUDE.md", `# Mine\n\n${LEGACY_CLAUDE_SECTION}`);
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(await read(ctx, "CLAUDE.md")).toBe("@AGENTS.md\n\n# Mine\n");
  });

  test("claudeImport=false leaves CLAUDE.md out", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx, { claudeImport: false });
    expect(await ctx.exists("AGENTS.md")).toBe(true);
    expect(await ctx.exists("CLAUDE.md")).toBe(false);
  });

  test("none takes the block and the import out, deleting files that held nothing else", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx);
    await run(ctx, [stubBase, anbaseModule], {
      answers: { anbase: { agentInstructions: "none" } },
    });
    expect(await ctx.exists("AGENTS.md")).toBe(false);
    expect(await ctx.exists("CLAUDE.md")).toBe(false);
  });

  test("none keeps the project's own AGENTS.md text and its import", async () => {
    put("AGENTS.md", "# Project rules\n");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    await run(ctx, [stubBase, anbaseModule], {
      answers: { anbase: { agentInstructions: "none" } },
    });
    expect(await read(ctx, "AGENTS.md")).toBe("# Project rules\n");
    expect(await read(ctx, "CLAUDE.md")).toBe("@AGENTS.md\n");
  });

  test("a project recorded before anbase 0.2.0 keeps its CLAUDE.md section and gets no AGENTS.md", async () => {
    put("CLAUDE.md", LEGACY_CLAUDE_SECTION);
    const ctx = await newCtx();
    recordModule(ctx.manifest, "anbase", "0.1.0", { registry: "verdaccio" });
    await run(ctx, [], { resolveModule: lookup });
    expect(await ctx.exists("AGENTS.md")).toBe(false);
    expect(await read(ctx, "CLAUDE.md")).toBe(LEGACY_CLAUDE_SECTION);
    expect(await ctx.exists(".claude/settings.json")).toBe(false);
  });

  test("the API section follows openapi and mcp, whichever run applies them", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(await read(ctx, "AGENTS.md")).not.toContain("### API");
    recordModule(ctx.manifest, "openapi", "0.1.0", {});
    recordModule(ctx.manifest, "mcp", "0.1.0", {});
    await run(ctx, [], { resolveModule: lookup });
    const agents = await read(ctx, "AGENTS.md");
    expect(agents).toContain(
      "- OpenAPI document of every route: `GET http://localhost:8080/openapi/json` (by default served only where OPENAPI_ENABLED=true, which .env.example sets for local runs, or under a test runner; an extension file can override the gate).",
    );
    expect(agents).toContain(
      "- API reference page: `http://localhost:8080/openapi`.",
    );
    expect(agents).toContain(
      "- MCP endpoint: `http://localhost:8080/mcp`; its tools are in `apps/backend/src/mcp/tools.ts`.",
    );
  });

  test("the API section names the dev MCP endpoint with its gate and tools", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx);
    recordModule(ctx.manifest, "dev-mcp", "0.1.0", {
      path: "/agent/dev",
      tools: ["recent_errors", "query_db"],
    });
    await run(ctx, [], { resolveModule: lookup });
    expect(await read(ctx, "AGENTS.md")).toContain(
      "- Dev MCP endpoint for this project's coding agent: `http://localhost:8080/agent/dev` (Streamable HTTP, local runs only, where DEV_MCP_ENABLED=true): recent_errors, query_db.",
    );
  });
});

describe("agent config", () => {
  test("claudePlugin=false writes the MCP server into .mcp.json and pins the CLI", async () => {
    put("package.json", JSON.stringify({ name: "demo" }));
    const ctx = await newCtx();
    await applyAnbase(ctx, { claudePlugin: false });
    expect(JSON.parse(await read(ctx, ".mcp.json"))).toEqual({
      mcpServers: {
        anbase: { command: "bun", args: ["run", "--silent", "anbase", "mcp"] },
      },
    });
    expect(await ctx.exists(".claude/settings.json")).toBe(false);
    expect(commands.flat().join(" ")).toContain("@anbase/cli@^");
  });

  test(".mcp.json carries non-default docs answers as the server's env", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx, {
      claudePlugin: false,
      guidelineScopes: "@anbase,@acme",
    });
    expect(JSON.parse(await read(ctx, ".mcp.json")).mcpServers.anbase).toEqual({
      command: "bun",
      args: ["run", "--silent", "anbase", "mcp"],
      env: { ANBASE_MCP_DOCS_SCOPES: "@anbase,@acme" },
    });
  });

  test("a CLI the project already declares is not installed again", async () => {
    put(
      "package.json",
      JSON.stringify({
        name: "demo",
        devDependencies: { "@anbase/cli": "0.30.0" },
      }),
    );
    const ctx = await newCtx();
    await applyAnbase(ctx, { mcpConfig: true });
    expect(commands).toEqual([]);
  });

  test("changing the answers moves anbase's keys and keeps the project's own", async () => {
    put(
      ".claude/settings.json",
      JSON.stringify({ permissions: { allow: ["Bash(bun test)"] } }, null, 2),
    );
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const settings = JSON.parse(await read(ctx, ".claude/settings.json"));
    expect(settings.permissions).toEqual({ allow: ["Bash(bun test)"] });
    expect(settings.enabledPlugins).toEqual({ "anbase-kit@anbase": true });

    await run(ctx, [stubBase, anbaseModule], {
      answers: {
        anbase: { claudePlugin: false, mcpServerName: "framework" },
      },
    });
    expect(JSON.parse(await read(ctx, ".claude/settings.json"))).toEqual({
      permissions: { allow: ["Bash(bun test)"] },
    });
    expect(
      Object.keys(JSON.parse(await read(ctx, ".mcp.json")).mcpServers),
    ).toEqual(["framework"]);
  });

  test("marketplace source, location, name and plugin name are answers", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx, {
      pluginMarketplaceSource: "git",
      pluginMarketplace: "https://git.example.com/acme/plugins.git",
      pluginMarketplaceName: "acme-tools",
      pluginName: "acme-kit",
    });
    const settings = JSON.parse(await read(ctx, ".claude/settings.json"));
    expect(settings.extraKnownMarketplaces).toEqual({
      "acme-tools": {
        source: {
          source: "git",
          url: "https://git.example.com/acme/plugins.git",
        },
      },
    });
    expect(settings.enabledPlugins).toEqual({ "acme-kit@acme-tools": true });

    await run(ctx, [stubBase, anbaseModule], {
      answers: {
        anbase: {
          pluginMarketplaceSource: "directory",
          pluginMarketplace: "../plugins",
        },
      },
    });
    const moved = JSON.parse(await read(ctx, ".claude/settings.json"));
    expect(moved.extraKnownMarketplaces).toEqual({
      anbase: { source: { source: "directory", path: "../plugins" } },
    });
    expect(moved.enabledPlugins).toEqual({ "anbase-kit@anbase": true });
  });

  test("a marketplace location of the wrong kind is refused", async () => {
    const ctx = await newCtx();
    await expect(
      applyAnbase(ctx, { pluginMarketplace: "https://example.com/x.git" }),
    ).rejects.toThrow("takes a GitHub repository");
  });

  test("pluginMcpSources empty leaves the plugin's own default", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx, { pluginMcpSources: "" });
    expect(
      JSON.parse(await read(ctx, ".claude/settings.json")).env,
    ).toBeUndefined();
  });

  test("a settings file that is not JSON is left alone with a warning", async () => {
    put(".claude/settings.json", "{ not json");
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(await read(ctx, ".claude/settings.json")).toBe("{ not json");
    expect(ctx.warnings.map((w) => w.code)).toContain(
      MODULE_WARNING_CODE.CONFIG_LEFT_ALONE,
    );
  });

  test("revert removes anbase's agent files and keys", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx);
    await anbaseModule.revert?.(
      ctx,
      ctx.manifest.modules.anbase?.answers ?? {},
    );
    for (const path of ["AGENTS.md", "CLAUDE.md", ".claude/settings.json"]) {
      expect(await ctx.exists(path)).toBe(false);
    }
  });
});
