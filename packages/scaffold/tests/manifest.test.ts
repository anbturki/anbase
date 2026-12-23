import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  MANIFEST_PATH,
  MANIFEST_VERSION,
  ManifestShapeError,
  ManifestVersionError,
  newManifest,
  readManifest,
  recordModule,
  writeManifest,
} from "../src/manifest";
import { MANIFEST_SHAPES, OWNERSHIP_MODE } from "../src/ownership";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-manifest-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("manifest", () => {
  test("newManifest produces a versioned, empty record", () => {
    const m = newManifest({ scope: "@my", appName: "my-app", preset: "empty" });
    expect(m.version).toBe(MANIFEST_SHAPES.managed.version);
    expect(m.scope).toBe("@my");
    expect(m.appName).toBe("my-app");
    expect(m.preset).toBe("empty");
    expect(m.modules).toEqual({});
  });

  test("write and read round-trips", async () => {
    const m = newManifest({ scope: "@my", appName: "x", preset: "empty" });
    recordModule(m, "base", "0.1.0");
    recordModule(m, "biome", "0.1.0", { quoteStyle: "double" });
    await writeManifest(dir, m);
    const loaded = await readManifest(dir);
    expect(loaded?.modules.base?.version).toBe("0.1.0");
    expect(loaded?.modules.biome?.answers).toEqual({ quoteStyle: "double" });
  });

  test("pinned packages round-trip, and a malformed list is refused", async () => {
    const m = newManifest({ scope: "@my", appName: "x", preset: "empty" });
    m.pinned = ["@acme/kit"];
    await writeManifest(dir, m);
    expect((await readManifest(dir))?.pinned).toEqual(["@acme/kit"]);
    await writeManifest(dir, { ...m, pinned: undefined });
    expect((await readManifest(dir))?.pinned).toBeUndefined();
    writeFileSync(
      join(dir, MANIFEST_PATH),
      JSON.stringify({ ...m, pinned: "@acme/kit" }),
    );
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestShapeError);
    writeFileSync(
      join(dir, MANIFEST_PATH),
      JSON.stringify({ ...m, pinned: ["Not A Package"] }),
    );
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestShapeError);
  });

  test("readManifest returns null when no manifest exists", async () => {
    expect(await readManifest(dir)).toBeNull();
  });

  test("recordModule records empty answers so a default apply is stated", async () => {
    const m = newManifest({ scope: "@my", appName: "a", preset: "empty" });
    recordModule(m, "base", "0.1.0", {});
    await writeManifest(dir, m);
    expect((await readManifest(dir))?.modules.base?.answers).toEqual({});
  });

  test("a module recorded without answers reads back with none", async () => {
    const m = newManifest({ scope: "@my", appName: "a", preset: "empty" });
    recordModule(m, "base", "0.1.0");
    await writeManifest(dir, m);
    const entry = (await readManifest(dir))?.modules.base;
    expect(entry && "answers" in entry).toBe(false);
  });

  test("readManifest rejects a manifest with a future version", async () => {
    const file = join(dir, MANIFEST_PATH);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        version: MANIFEST_VERSION + 1,
        scope: "@x",
        appName: "x",
        preset: "empty",
        createdAt: new Date().toISOString(),
        modules: {},
      }),
    );
    await expect(readManifest(dir)).rejects.toBeInstanceOf(
      ManifestVersionError,
    );
  });

  test("readManifest rejects malformed JSON", async () => {
    const file = join(dir, MANIFEST_PATH);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "{ not json");
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestShapeError);
  });

  test("readManifest rejects a manifest with missing required fields", async () => {
    const file = join(dir, MANIFEST_PATH);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ version: MANIFEST_VERSION }));
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestShapeError);
  });

  describe("ownership", () => {
    const fileText = () => Bun.file(join(dir, MANIFEST_PATH)).text();

    test("a managed manifest is written as before: version 2, files, no ownership field", async () => {
      const m = newManifest({ scope: "@my", appName: "x", preset: "empty" });
      await writeManifest(dir, m);
      const written = JSON.parse(await fileText());
      expect(written.version).toBe(2);
      expect(written.files).toEqual({});
      expect("ownership" in written).toBe(false);
      expect((await readManifest(dir))?.ownership).toBeUndefined();
    });

    test("a create-once manifest is version 3 with no files record", async () => {
      const m = newManifest({
        scope: "@my",
        appName: "x",
        preset: "empty",
        ownership: OWNERSHIP_MODE.createOnce,
      });
      recordModule(m, "base", "0.1.0", { portBlock: 3900 });
      await writeManifest(dir, m);
      const written = JSON.parse(await fileText());
      expect(written.version).toBe(
        MANIFEST_SHAPES[OWNERSHIP_MODE.createOnce].version,
      );
      expect(written.ownership).toBe("create-once");
      expect("files" in written).toBe(false);
      const read = await readManifest(dir);
      expect(read?.ownership).toBe("create-once");
      expect(read?.files).toEqual({});
      expect(read?.modules.base?.answers).toEqual({ portBlock: 3900 });
    });

    test("an unknown ownership value is refused", async () => {
      const file = join(dir, MANIFEST_PATH);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({
          version: MANIFEST_VERSION,
          ownership: "owned",
          scope: "@x",
          appName: "x",
          preset: "empty",
          createdAt: new Date().toISOString(),
          modules: {},
        }),
      );
      await expect(readManifest(dir)).rejects.toThrow(
        "`ownership` must be one of create-once, managed",
      );
    });
  });
});
