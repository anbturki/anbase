import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  findBuiltInModule,
  findModule,
  listBuiltInModules,
  listModuleCandidates,
  listModules,
  listRegisteredPackages,
  listUnregisteredCandidates,
  modulesByIds,
} from "../src/discovery";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-discovery-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeKeywordModule(id: string): string {
  const pkgDir = join(dir, "node_modules", `anbase-module-${id}`);
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(
    join(pkgDir, "package.json"),
    JSON.stringify({
      name: `anbase-module-${id}`,
      version: "0.0.1",
      type: "module",
      main: "./index.js",
      keywords: ["anbase-module"],
      scripts: { postinstall: "node setup.js" },
    }),
  );
  const marker = join(pkgDir, "imported");
  writeFileSync(
    join(pkgDir, "index.js"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "yes");\nexport default { id: ${JSON.stringify(id)}, name: ${JSON.stringify(id)}, description: "x", category: "devops", version: "0.0.1", apply: async () => {} };`,
  );
  return marker;
}

describe("built-in registry", () => {
  test("lists every built-in module in authored order", () => {
    expect(listBuiltInModules().map((m) => m.id)).toEqual([
      "base",
      "biome",
      "anbase",
      "shared",
      "db",
      "backend",
      "compose",
      "client",
      "ui",
      "query",
      "forms",
      "theme",
      "i18n",
      "eden",
      "auth",
      "cache",
      "storage",
      "email",
      "posthog",
      "stripe",
      "polar",
      "turborepo",
      "cloudflare-workers",
      "backend-workers",
      "audit",
      "rate-limit",
      "mcp",
      "openapi",
      "dev-mcp",
      "terraform",
      "github-actions",
    ]);
  });

  test("modulesByIds resolves built-ins and rejects unknown ids", () => {
    expect(modulesByIds(["base", "biome"]).map((m) => m.id)).toEqual([
      "base",
      "biome",
    ]);
    expect(() => modulesByIds(["nope"])).toThrow("Unknown module: nope");
  });

  test("listModules without a cwd stays built-in-only", async () => {
    const modules = await listModules();
    expect(modules).toEqual(listBuiltInModules());
  });
});

describe("keyword discovery", () => {
  test("a keyword package is listed as a candidate and never imported", async () => {
    const marker = writeKeywordModule("extra");
    const ids = (await listModules(dir)).map((m) => m.id);
    expect(ids).not.toContain("extra");
    expect(await findModule("extra", dir)).toBeUndefined();
    expect(await listModuleCandidates(dir)).toEqual([
      {
        name: "anbase-module-extra",
        version: "0.0.1",
        declaredIn: undefined,
        installScripts: ["postinstall"],
      },
    ]);
    expect(existsSync(marker)).toBe(false);
  });

  test("a candidate records the root package.json field declaring it", async () => {
    writeKeywordModule("extra");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ devDependencies: { "anbase-module-extra": "0.0.1" } }),
    );
    const [candidate] = await listModuleCandidates(dir);
    expect(candidate?.declaredIn).toBe("devDependencies");
  });

  test("a registered candidate is not listed as unregistered", async () => {
    writeKeywordModule("extra");
    writeKeywordModule("other");
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: ["anbase-module-extra"] };`,
    );
    const names = (await listUnregisteredCandidates(dir)).map((c) => c.name);
    expect(names).toEqual(["anbase-module-other"]);
  });
});

describe("anbase.config.ts discovery", () => {
  test("an inline Module in the project config is registered", async () => {
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: [{ id: "inline", name: "Inline", description: "x", category: "devops", version: "0.0.1", apply: async () => {} }] };`,
    );
    const ids = (await listModules(dir)).map((m) => m.id);
    expect(ids).toContain("inline");
  });

  test("turborepo observes a registered module that declares taskEnv", async () => {
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: [{ id: "inline", name: "Inline", description: "x", category: "devops", version: "0.0.1", apply: async () => {}, taskEnv: () => [] }] };`,
    );
    const turborepo = (await listModules(dir)).find(
      (m) => m.id === "turborepo",
    );
    expect(turborepo?.observes).toContain("inline");
    expect((await findModule("turborepo", dir))?.observes).toContain("inline");
  });

  test("a package name in the project config is imported", async () => {
    const marker = writeKeywordModule("extra");
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: ["anbase-module-extra"] };`,
    );
    expect((await findModule("extra", dir))?.id).toBe("extra");
    expect(await listRegisteredPackages(dir)).toEqual(["anbase-module-extra"]);
    expect(existsSync(marker)).toBe(true);
  });

  test("a registered module colliding with a built-in id loses", async () => {
    writeKeywordModule("biome");
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: ["anbase-module-biome"] };`,
    );
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const biomes = (await listModules(dir)).filter((m) => m.id === "biome");
    warn.mockRestore();
    expect(biomes).toHaveLength(1);
    expect(biomes[0]).toBe(findBuiltInModule("biome"));
  });

  test("a relative project path still loads the project config", async () => {
    writeFileSync(
      join(dir, "anbase.config.ts"),
      `export default { modules: [{ id: "relative-inline", name: "Relative", description: "x", category: "devops", version: "0.0.1", apply: async () => {} }] };\n`,
    );
    const ids = (await listModules(relative(process.cwd(), dir))).map(
      (module) => module.id,
    );
    expect(ids).toContain("relative-inline");
  });

  test("a malformed config throws a clear error", async () => {
    writeFileSync(
      join(dir, "anbase.config.ts"),
      "export default { modules: 42 };",
    );
    expect(listModules(dir)).rejects.toThrow("must default-export an object");
  });
});
