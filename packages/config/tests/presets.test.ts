import { describe, expect, test } from "bun:test";
import { PRESET_FILES, PRESET_KINDS, presetPath } from "../src/index";

describe("presets", () => {
  test("every declared preset resolves to a file that exists", async () => {
    for (const kind of PRESET_KINDS) {
      expect(await Bun.file(presetPath(kind)).exists()).toBe(true);
    }
  });

  test("every preset is valid JSON", async () => {
    for (const kind of PRESET_KINDS) {
      expect(await Bun.file(presetPath(kind)).json()).toBeObject();
    }
  });

  test("the file map covers exactly the declared kinds", () => {
    expect(Object.keys(PRESET_FILES).sort()).toEqual([...PRESET_KINDS].sort());
  });
});
