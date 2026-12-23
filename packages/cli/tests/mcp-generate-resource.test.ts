import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createLogger, run } from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import { MCP_TOOL } from "../src/mcp/tool-names";
import type { BuiltInModuleId } from "../src/module-ids";
import { call, clientFor, settingsFor } from "./support/mcp-client";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];
const ARGS = { name: "note", answers: { "resource.fields": "title:text" } };

let root: string;
let project: string;

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-mcp-resource-")));
  project = join(root, "api");
  mkdirSync(project);
  const ctx = await createCtx({
    cwd: project,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, modulesByIds([...API]), {});
  await ctx.saveManifest();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("plan_generate_resource and generate_resource", () => {
  test("the plan is the CLI's dry run and writes nothing", async () => {
    const client = await clientFor(settingsFor(root));
    const plan = await call(client, MCP_TOOL.planGenerateResource, {
      ...ARGS,
      projectDir: project,
    });
    expect(plan.structured.ok).toBe(true);
    expect(plan.structured.data?.dryRun).toBe(true);
    expect(plan.structured.cli).toContain("generate resource");
    expect(existsSync(join(project, "packages/db/src/schemas/note.ts"))).toBe(
      false,
    );
  });

  test("the apply runs the command with --yes, without a confirm token", async () => {
    const lines: string[][] = [];
    const client = await clientFor(settingsFor(root), {
      run: async (argv) => {
        lines.push([...argv]);
        return {
          v: 1,
          ok: true,
          command: "generate",
          data: { resource: "note", applied: true },
        };
      },
    });
    const applied = await call(client, MCP_TOOL.generateResource, {
      ...ARGS,
      projectDir: project,
    });
    expect(applied.structured.ok).toBe(true);
    const line = lines.at(-1) ?? [];
    expect(line.slice(0, 2)).toEqual(["generate", "resource"]);
    expect(line).toContain("--yes");
    expect(line).toContain("--answer=resource.fields=title:text");
    expect(line.slice(-2)).toEqual(["--", "note"]);
  });
});
