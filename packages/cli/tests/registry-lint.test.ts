import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BIOME_CONFIG, BIOME_VERSION } from "../src/modules/biome";
import { REGISTRY, REGISTRY_ITEM_IDS } from "../src/registry";

let cwd: string;

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), "anbase-registry-lint-"));
  const config = { ...BIOME_CONFIG, vcs: { enabled: false } };
  await writeFile(join(cwd, "biome.json"), JSON.stringify(config));
  // Biome enables its React rules only when a manifest declares react.
  const manifest = { dependencies: { next: "*", react: "*" } };
  await writeFile(join(cwd, "package.json"), JSON.stringify(manifest));
  for (const id of REGISTRY_ITEM_IDS) {
    for (const file of REGISTRY[id].files) {
      const path = join(cwd, id, file.target);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content);
    }
  }
});

afterAll(async () => {
  await rm(cwd, { recursive: true, force: true });
});

test("every registry file passes a scaffolded project's biome lint", async () => {
  const biome = Bun.resolveSync("@biomejs/biome/bin/biome", import.meta.dir);
  const proc = Bun.spawn([biome, "lint", "--error-on-warnings", "."], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  expect({ exitCode, stdout, stderr }).toMatchObject({ exitCode: 0 });
});

test("scaffolds pin the same biome this repo lints the registry with", async () => {
  const manifest = Bun.resolveSync(
    "@biomejs/biome/package.json",
    import.meta.dir,
  );
  const { version } = await Bun.file(manifest).json();
  expect(version).toBe(BIOME_VERSION);
});
