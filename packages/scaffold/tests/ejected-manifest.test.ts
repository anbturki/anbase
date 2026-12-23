import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { EjectedEntry } from "../src/ejected";
import {
  EJECTED_MANIFEST_VERSION,
  MANIFEST_PATH,
  ManifestShapeError,
  newManifest,
  readManifest,
  writeManifest,
} from "../src/manifest";
import { MANIFEST_SHAPES, OWNERSHIP_MODE } from "../src/ownership";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-ejected-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const ENTRY: EjectedEntry = {
  version: "0.3.2",
  gitRef: "a".repeat(40),
  integrity: "sha512-abc",
  dir: "packages/anbase-errors",
  source: "git-ref",
  repo: "https://github.com/anbturki/anbase.git",
  exports: "source",
  manager: "bun",
  link: "overrides",
  contentHash: "f".repeat(64),
  pinned: true,
};

function writeRaw(manifest: Record<string, unknown>): void {
  const path = join(dir, MANIFEST_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(manifest));
}

describe("ejected packages in the manifest", () => {
  test("round-trip in both ownership modes, at a version an older CLI refuses", async () => {
    for (const ownership of [
      OWNERSHIP_MODE.managed,
      OWNERSHIP_MODE.createOnce,
    ]) {
      const manifest = newManifest({
        scope: "@my",
        appName: "x",
        preset: "empty",
        ownership,
      });
      manifest.ejected = { "@anbase/errors": ENTRY };
      await writeManifest(dir, manifest);
      const raw = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
      expect(raw.version).toBe(
        Math.max(MANIFEST_SHAPES[ownership].version, EJECTED_MANIFEST_VERSION),
      );
      expect(raw.version).toBeGreaterThan(
        MANIFEST_SHAPES[OWNERSHIP_MODE.managed].version,
      );
      expect((await readManifest(dir))?.ejected).toEqual({
        "@anbase/errors": ENTRY,
      });
    }
  });

  test("a managed manifest goes back to its own version once nothing is ejected", async () => {
    const manifest = newManifest({
      scope: "@my",
      appName: "x",
      preset: "empty",
    });
    manifest.ejected = { "@anbase/errors": ENTRY };
    await writeManifest(dir, manifest);
    const read = await readManifest(dir);
    if (!read) throw new Error("manifest not written");
    read.ejected = undefined;
    await writeManifest(dir, read);
    const raw = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
    expect(raw.version).toBe(MANIFEST_SHAPES[OWNERSHIP_MODE.managed].version);
  });

  test("a managed manifest is written byte for byte as before the ownership and ejected fields", async () => {
    const legacy = {
      version: 2,
      cliVersion: "0.23.0",
      scope: "@my",
      appName: "x",
      preset: "api",
      createdAt: "2026-09-01T00:00:00.000Z",
      modules: {
        base: {
          version: "0.1.0",
          appliedAt: "2026-09-01T00:00:00.000Z",
          answers: {},
        },
      },
      files: { "package.json": { module: "base", kind: "patched" } },
      pinned: ["@anbase/elysia"],
    };
    const text = `${JSON.stringify(legacy, null, 2)}\n`;
    const path = join(dir, MANIFEST_PATH);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    const read = await readManifest(dir);
    if (!read) throw new Error("manifest not read");
    await writeManifest(dir, read);
    expect(readFileSync(path, "utf8")).toBe(text);
  });

  test("a manifest without the field reads as before, and is written without it", async () => {
    const manifest = newManifest({
      scope: "@my",
      appName: "x",
      preset: "empty",
    });
    await writeManifest(dir, manifest);
    expect((await readManifest(dir))?.ejected).toBeUndefined();
    expect(readFileSync(join(dir, MANIFEST_PATH), "utf8")).not.toContain(
      "ejected",
    );
  });

  test("an entry with a path outside the project or a bad source is refused", async () => {
    const base = {
      version: 2,
      scope: "@my",
      appName: "x",
      preset: "empty",
      createdAt: "t",
      modules: {},
    };
    for (const bad of [
      { ...ENTRY, dir: "../elsewhere" },
      { ...ENTRY, source: "registry-tarball" },
    ]) {
      writeRaw({ ...base, ejected: { "@anbase/errors": bad } });
      await expect(readManifest(dir)).rejects.toBeInstanceOf(
        ManifestShapeError,
      );
    }
    writeRaw({ ...base, ejected: { "not a name": ENTRY } });
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestShapeError);
  });
});
