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
import {
  EJECTED_MANIFEST_VERSION,
  MANIFEST_PATH,
  ManifestShapeError,
  newManifest,
  RESOURCES_MANIFEST_VERSION,
  readManifest,
  writeManifest,
} from "../src/manifest";
import { MANIFEST_SHAPES, OWNERSHIP_MODE } from "../src/ownership";
import type { ResourceEntry } from "../src/resources";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-resources-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const ENTRY: ResourceEntry = {
  generator: "resource",
  version: "0.1.0",
  generatedAt: "2026-10-15T00:00:00.000Z",
  answers: { fields: "title:text", scope: "account_id" },
};

function writeRaw(manifest: Record<string, unknown>): void {
  const path = join(dir, MANIFEST_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(manifest));
}

function baseRaw(): Record<string, unknown> {
  return {
    version: 3,
    scope: "@my",
    appName: "x",
    preset: "api",
    createdAt: "2026-10-15T00:00:00.000Z",
    ownership: OWNERSHIP_MODE.createOnce,
    modules: {},
  };
}

describe("generated resources in the manifest", () => {
  test("round-trip, at a version above every CLI that predates resources", async () => {
    for (const ownership of [
      OWNERSHIP_MODE.managed,
      OWNERSHIP_MODE.createOnce,
    ]) {
      const manifest = newManifest({
        scope: "@my",
        appName: "x",
        preset: "api",
        ownership,
      });
      manifest.resources = { note: ENTRY };
      await writeManifest(dir, manifest);
      const raw = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
      expect(raw.version).toBe(RESOURCES_MANIFEST_VERSION);
      expect((await readManifest(dir))?.resources).toEqual({ note: ENTRY });
    }
  });

  test("a CLI that reads up to the ejected version refuses it instead of dropping the record", () => {
    // Every CLI released before resources reads up to EJECTED_MANIFEST_VERSION
    // (create-once and ejected manifests are version 3), so only a higher
    // version makes it refuse the file rather than parse it and lose `resources`.
    expect(RESOURCES_MANIFEST_VERSION).toBeGreaterThan(
      EJECTED_MANIFEST_VERSION,
    );
    expect(RESOURCES_MANIFEST_VERSION).toBeGreaterThan(
      MANIFEST_SHAPES[OWNERSHIP_MODE.createOnce].version,
    );
  });

  test("an empty resources section keeps the manifest's own version", async () => {
    const manifest = newManifest({ scope: "@my", appName: "x", preset: "api" });
    manifest.resources = {};
    manifest.ejected = {};
    await writeManifest(dir, manifest);
    const raw = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
    expect(raw.version).toBeLessThan(RESOURCES_MANIFEST_VERSION);
  });

  test("a managed manifest keeps its own version while no resource is recorded", async () => {
    const manifest = newManifest({ scope: "@my", appName: "x", preset: "api" });
    manifest.resources = {};
    await writeManifest(dir, manifest);
    const raw = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
    expect(raw.version).toBe(MANIFEST_SHAPES[OWNERSHIP_MODE.managed].version);
  });

  test("a manifest without resources reads as before", async () => {
    writeRaw(baseRaw());
    expect((await readManifest(dir))?.resources).toBeUndefined();
  });

  test("a malformed entry or name is refused", async () => {
    for (const resources of [
      [],
      { note: { ...ENTRY, answers: "x" } },
      { note: { ...ENTRY, generator: "" } },
      { "1note": ENTRY },
    ]) {
      writeRaw({ ...baseRaw(), resources });
      await expect(readManifest(dir)).rejects.toBeInstanceOf(
        ManifestShapeError,
      );
    }
  });
});
