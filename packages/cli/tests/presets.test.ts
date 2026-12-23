import { describe, expect, test } from "bun:test";
import { findBuiltInModule } from "../src/discovery";
import { getPreset, listPresets, PRESET_IDS, PRESETS } from "../src/presets";

describe("presets", () => {
  test("every declared id has an entry and round-trips through getPreset", () => {
    for (const id of PRESET_IDS) {
      expect(PRESETS[id].id).toBe(id);
      expect(getPreset(id)?.id).toBe(id);
    }
    expect(getPreset("nope")).toBeUndefined();
    expect(listPresets().map((p) => p.id)).toEqual([...PRESET_IDS]);
  });

  test("every module in an available preset is a built-in", () => {
    for (const preset of listPresets()) {
      if (!preset.available) continue;
      for (const moduleId of preset.modules) {
        expect(findBuiltInModule(moduleId)?.id).toBe(moduleId);
      }
    }
  });

  test("every available preset carries what its own modules require", () => {
    const missing: string[] = [];
    for (const preset of listPresets()) {
      if (!preset.available) continue;
      const included = new Set<string>(preset.modules);
      for (const moduleId of preset.modules) {
        for (const required of findBuiltInModule(moduleId)?.requires ?? []) {
          if (included.has(required)) continue;
          missing.push(`${preset.id}: ${moduleId} requires ${required}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("full is exactly the union of web and api, plus its own joining modules", () => {
    // Pinned because `full` used to hand-copy both lists: a module added to
    // web or api then silently failed to reach it, while the description kept
    // promising the union.
    const full = new Set(PRESETS.full.modules);

    for (const moduleId of [...PRESETS.web.modules, ...PRESETS.api.modules]) {
      expect(full.has(moduleId)).toBe(true);
    }

    const joining = PRESETS.full.modules.filter(
      (id) =>
        !PRESETS.web.modules.includes(id) && !PRESETS.api.modules.includes(id),
    );
    expect(joining).toEqual(["eden", "auth"]);
  });

  test("no preset lists the same module twice", () => {
    for (const preset of listPresets()) {
      expect([...new Set(preset.modules)]).toEqual([...preset.modules]);
    }
  });

  test("the api preset carries the anbase wiring before any @anbase consumer", () => {
    const modules: readonly string[] = PRESETS.api.modules;
    const anbaseIndex = modules.indexOf("anbase");
    expect(anbaseIndex).toBeGreaterThanOrEqual(0);
    for (const consumer of ["shared", "db", "backend"]) {
      expect(modules.indexOf(consumer)).toBeGreaterThan(anbaseIndex);
    }
  });
});
