import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { missingPackageDocs, writePackageDocs } from "./lib/package-docs-build";

const SCRIPT = join(import.meta.dir, "build-package-docs.ts");

let dir: string;
let packageDir: string;
let skillsDir: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-package-docs-"));
  packageDir = join(dir, "packages", "thing");
  skillsDir = join(dir, "skills");
  await Bun.write(
    join(packageDir, "package.json"),
    JSON.stringify({
      name: "@anbase/thing",
      version: "0.4.2",
      description: "Does things.",
    }),
  );
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function check() {
  return Bun.spawnSync(["bun", SCRIPT, "--check", packageDir], {
    stderr: "pipe",
  });
}

describe("writePackageDocs", () => {
  test("writes dist/docs from the package's skill, at the package's version", async () => {
    await Bun.write(
      join(skillsDir, "anbase-thing", "SKILL.md"),
      "---\nname: anbase-thing\ndescription: x\n---\n\n# @anbase/thing\n\n## Usage\n\nthing()\n",
    );

    expect(await writePackageDocs(packageDir, skillsDir)).toMatchObject({
      written: true,
    });
    const docs = join(packageDir, "dist", "docs");
    const index = readFileSync(join(docs, "index.md"), "utf8");
    expect(index).toContain("package: '@anbase/thing'");
    expect(index).toContain("version: '0.4.2'");
    expect(readFileSync(join(docs, "llms.txt"), "utf8")).toContain(
      "- [Usage](index.md): lines",
    );
    expect(missingPackageDocs(packageDir)).toEqual([]);
    expect(check().exitCode).toBe(0);
  });

  test("a package without a skill writes nothing, and --check refuses it", async () => {
    const result = await writePackageDocs(packageDir, skillsDir);
    expect(result).toEqual({
      written: false,
      skillPath: join(skillsDir, "anbase-thing", "SKILL.md"),
    });
    expect(existsSync(join(packageDir, "dist", "docs"))).toBe(false);

    const refused = check();
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr.toString()).toContain("dist/docs/index.md");
  });

  test("--check names every file the format defines that is missing", async () => {
    await Bun.write(join(packageDir, "dist", "docs", "index.md"), "x");
    expect(missingPackageDocs(packageDir)).toEqual([
      "dist/docs/llms.txt",
      "dist/docs/llms-full.txt",
    ]);
    expect(check().exitCode).toBe(1);
  });
});
