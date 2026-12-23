import { describe, expect, test } from "bun:test";
import { listBuiltInModules } from "../src/discovery";
import { BUILT_IN_MODULE_IDS } from "../src/module-ids";

describe("BUILT_IN_MODULE_IDS", () => {
  test("matches the registry exactly, in order", () => {
    // The type is what makes a typo in a `requires`/`observes`/preset entry a
    // compile error, but only this keeps the list honest: a module added to
    // discovery.ts without an entry here would otherwise be unreferenceable
    // from a preset, and an entry left behind after a module is deleted would
    // typecheck forever against a module that no longer exists.
    expect(listBuiltInModules().map((m) => m.id)).toEqual([
      ...BUILT_IN_MODULE_IDS,
    ]);
  });

  test("has no duplicates", () => {
    expect([...new Set(BUILT_IN_MODULE_IDS)]).toHaveLength(
      BUILT_IN_MODULE_IDS.length,
    );
  });
});
