import { describe, expect, test } from "bun:test";
import { REGISTRY_ITEM_IDS } from "../src/registry";
import { localRegistrySource } from "../src/registry/source/local";

describe("localRegistrySource", () => {
  test("index lists every bundled item", async () => {
    const index = await localRegistrySource.index();
    expect(index.map((entry) => entry.id).sort()).toEqual(
      [...REGISTRY_ITEM_IDS].sort(),
    );
  });

  test("item resolves a known id", async () => {
    const item = await localRegistrySource.item("sonner");
    expect(item?.id).toBe("sonner");
  });

  test("item returns undefined for an unknown id", async () => {
    expect(await localRegistrySource.item("does-not-exist")).toBeUndefined();
  });
});
