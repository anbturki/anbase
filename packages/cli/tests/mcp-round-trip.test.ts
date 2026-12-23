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
import {
  createCtx,
  createLogger,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import { MCP_TOOL } from "../src/mcp/tool-names";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  COPY_DIR,
  createProject,
  createUpstream,
  useGitIdentity,
} from "./support/eject-fixture";
import { call, clientFor, settingsFor } from "./support/mcp-client";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
  "compose",
];

let root: string;

/** Records each `bun add` in the workspace's package.json, as the real install would, without a registry. */
function fakeExec(cwd: string): UpgradeExec {
  return async (cmd, args, opts) => {
    if (cmd !== "bun" || args[0] !== "add") return OK;
    const path = join(opts?.cwd ?? cwd, "package.json");
    const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
    for (const spec of args.slice(1).filter((a) => !a.startsWith("-"))) {
      const at = spec.indexOf("@", 1);
      pkg.dependencies ??= {};
      pkg.dependencies[spec.slice(0, at)] = spec.slice(at + 1);
    }
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
    return OK;
  };
}

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-mcp-round-trip-")));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("confirm round trips through the real commands", () => {
  test("remove_module: two previews agree, and the token removes the module", async () => {
    const project = join(root, "api");
    mkdirSync(project);
    const ctx = await createCtx({
      cwd: project,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
      exec: fakeExec(project),
    });
    await run(ctx, modulesByIds(API));
    const client = await clientFor(settingsFor(root));
    const args = { module: "compose", projectDir: project };

    const planA = await call(client, MCP_TOOL.planRemove, args);
    const planB = await call(client, MCP_TOOL.planRemove, args);
    expect(planA.structured.ok).toBe(true);
    expect(planB.structured.data).toEqual(planA.structured.data);

    const first = await call(client, MCP_TOOL.remove, args);
    expect(first.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
    const applied = await call(
      client,
      MCP_TOOL.remove,
      first.structured.error?.next?.[0]?.arguments ?? {},
    );
    expect(applied.structured.error).toBeUndefined();
    expect(applied.structured.ok).toBe(true);
    const manifest = readFileSync(
      join(project, ".anbase/manifest.json"),
      "utf8",
    );
    expect(JSON.parse(manifest).modules.compose).toBeUndefined();
  }, 60_000);

  test("eject_package: two previews agree, and the token ejects the package", async () => {
    useGitIdentity();
    const fixtures = join(root, "eject");
    mkdirSync(fixtures);
    const repo = await createUpstream(fixtures);
    const project = await createProject(fixtures);
    const client = await clientFor(settingsFor(root));
    const args = {
      package: "errors",
      source: "local-checkout",
      repo,
      install: false,
      projectDir: project,
    };

    const planA = await call(client, MCP_TOOL.planEject, args);
    const planB = await call(client, MCP_TOOL.planEject, args);
    expect(planA.structured.ok).toBe(true);
    expect(planB.structured.data).toEqual(planA.structured.data);

    const first = await call(client, MCP_TOOL.eject, args);
    expect(first.structured.error?.code).toBe("CONFIRMATION_REQUIRED");
    const applied = await call(
      client,
      MCP_TOOL.eject,
      first.structured.error?.next?.[0]?.arguments ?? {},
    );
    expect(applied.structured.error).toBeUndefined();
    expect(existsSync(join(project, COPY_DIR, "package.json"))).toBe(true);
  }, 60_000);
});
