import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CtxTarget, createCtx, loadOrCreateCtx } from "../src/ctx";
import { manifestFile, readManifest } from "../src/manifest";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-ctx-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function options(overrides: { target?: CtxTarget } = {}) {
  return {
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "empty",
    target: overrides.target ?? "disk",
  };
}

describe("ctx paths", () => {
  test("resolve joins relative parts onto cwd", async () => {
    const ctx = await createCtx(options());
    expect(ctx.resolve("apps", "backend")).toBe(join(dir, "apps", "backend"));
  });

  test("write, read, exists, and deleteFile are cwd-relative", async () => {
    const ctx = await createCtx(options());
    await ctx.write("nested/file.txt", "hello\n");
    expect(await ctx.exists("nested/file.txt")).toBe(true);
    expect(await ctx.read("nested/file.txt")).toBe("hello\n");
    expect(readFileSync(join(dir, "nested/file.txt"), "utf8")).toBe("hello\n");
    await ctx.deleteFile("nested/file.txt");
    expect(await ctx.exists("nested/file.txt")).toBe(false);
  });
});

describe("ctx package.json helpers", () => {
  test("addScript targets the workspace's own manifest", async () => {
    const ctx = await createCtx(options());
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root" }));
    await ctx.addScript(".", "check", "biome check .");
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(pkg.scripts.check).toBe("biome check .");
  });

  test("patchPkg with create writes a fresh manifest in a sub-path", async () => {
    const ctx = await createCtx(options());
    await ctx.ensureDir("packages/shared");
    await ctx.patchPkg(
      "packages/shared",
      (pkg) => {
        pkg.name ??= "@demo/shared";
      },
      { create: true },
    );
    const pkg = JSON.parse(
      readFileSync(join(dir, "packages/shared/package.json"), "utf8"),
    );
    expect(pkg.name).toBe("@demo/shared");
  });
});

describe("ctx env and compose helpers", () => {
  test("addEnv writes .env.example and removeEnv comments the key", async () => {
    const ctx = await createCtx(options());
    await ctx.addEnv({ API_URL: { value: "http://localhost:8080" } });
    expect(await ctx.read(".env.example")).toContain(
      "API_URL=http://localhost:8080",
    );
    await ctx.removeEnv(["API_URL"]);
    expect(await ctx.read(".env.example")).toContain(
      "# API_URL=http://localhost:8080",
    );
  });

  test("addComposeService writes compose.yaml at the project root", async () => {
    const ctx = await createCtx(options());
    await ctx.addComposeService("db", { image: "postgres:17-alpine" });
    expect(await ctx.read("compose.yaml")).toContain("postgres:17-alpine");
  });
});

describe("ctx exec", () => {
  test("a render ctx records exec instead of running it", async () => {
    const ctx = await createCtx(options({ target: "render" }));
    const result = await ctx.exec("definitely-not-a-real-command", ["--flag"]);
    await ctx.bunAdd("apps/web", ["zod"]);
    expect(result.exitCode).toBe(0);
    expect(ctx.recorded).toEqual([
      { cmd: "definitely-not-a-real-command", args: ["--flag"], cwd: dir },
      { cmd: "bun", args: ["add", "zod"], cwd: join(dir, "apps/web") },
    ]);
  });

  test("a disk ctx runs exec and records nothing", async () => {
    const ctx = await createCtx(options());
    await expect(
      ctx.exec("definitely-not-a-real-command", ["--flag"]),
    ).rejects.toThrow();
    expect(ctx.recorded).toEqual([]);
  });

  test("a render ctx creates a missing workspace package.json on patch", async () => {
    const ctx = await createCtx(options({ target: "render" }));
    await ctx.addScript("apps/client", "dev", "next dev");
    const pkg = JSON.parse(
      readFileSync(join(dir, "apps/client/package.json"), "utf8"),
    );
    expect(pkg.scripts.dev).toBe("next dev");
  });

  test("bunRemove is a no-op when none of the packages are installed", async () => {
    const ctx = await createCtx(options());
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "root", dependencies: { left: "1.0.0" } }),
    );
    await ctx.bunRemove(".", ["never-installed"]);
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(pkg.dependencies.left).toBe("1.0.0");
  });
});

describe("manifest lifecycle", () => {
  test("createCtx does not persist a manifest until saveManifest", async () => {
    const ctx = await createCtx(options());
    expect(await readManifest(dir)).toBeNull();
    await ctx.saveManifest();
    expect(await readManifest(dir)).not.toBeNull();
  });

  test("loadOrCreateCtx persists immediately and reloads the same manifest", async () => {
    const first = await loadOrCreateCtx(options());
    first.manifest.modules.base = { version: "0.1.0", appliedAt: "now" };
    await first.saveManifest();

    const second = await createCtx(options());
    expect(second.manifest.modules.base?.version).toBe("0.1.0");
    expect(readFileSync(manifestFile(dir), "utf8")).toContain('"base"');
  });
});

describe("pinned packages and a module's bun add", () => {
  async function pinnedCtx(pinned: string[] | undefined) {
    const calls: (readonly string[])[] = [];
    const ctx = await createCtx({
      ...options(),
      exec: async (_cmd, args) => {
        calls.push(args);
        return { stdout: "", stderr: "", exitCode: 0 };
      },
    });
    ctx.manifest.pinned = pinned;
    await ctx.write(
      "apps/api/package.json",
      JSON.stringify({
        dependencies: { "@acme/env": "^0.1.0" },
        devDependencies: { "@acme/tool": "0.2.0" },
      }),
    );
    return { ctx, calls };
  }

  test("a pinned package the workspace declares is left out of bun add", async () => {
    const { ctx, calls } = await pinnedCtx(["@acme/env", "@acme/tool"]);
    await ctx.bunAdd("apps/api", ["@acme/env@^0.4.0", "zod@^4.0.0"]);
    await ctx.bunAddDev("apps/api", ["@acme/tool@^0.3.0"]);
    expect(calls).toEqual([["add", "zod@^4.0.0"]]);
  });

  test("a pinned package the workspace lacks is still installed", async () => {
    const { ctx, calls } = await pinnedCtx(["@acme/kit"]);
    await ctx.bunAdd("apps/api", ["@acme/kit@^1.0.0"]);
    expect(calls).toEqual([["add", "@acme/kit@^1.0.0"]]);
  });

  test("without pins every spec is added", async () => {
    const { ctx, calls } = await pinnedCtx(undefined);
    await ctx.bunAdd("apps/api", ["@acme/env@^0.4.0"]);
    await ctx.bunAddDev("apps/api", ["@acme/tool@^0.3.0"]);
    expect(calls).toEqual([
      ["add", "@acme/env@^0.4.0"],
      ["add", "-d", "@acme/tool@^0.3.0"],
    ]);
  });
});
