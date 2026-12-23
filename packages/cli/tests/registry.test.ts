import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findRegistryItem, REGISTRY, REGISTRY_ITEM_IDS } from "../src/registry";

describe("findRegistryItem", () => {
  test("resolves a known id", () => {
    expect(findRegistryItem("sonner")?.id).toBe("sonner");
  });

  test("returns undefined for an unknown id", () => {
    expect(findRegistryItem("does-not-exist")).toBeUndefined();
  });

  test("does not resolve inherited Object properties as component ids", () => {
    expect(findRegistryItem("toString")).toBeUndefined();
    expect(findRegistryItem("constructor")).toBeUndefined();
  });
});

describe("REGISTRY", () => {
  test("has exactly one entry per declared id", () => {
    expect(Object.keys(REGISTRY).sort()).toEqual([...REGISTRY_ITEM_IDS].sort());
  });

  test("every item has at least one file with non-empty content", () => {
    for (const id of REGISTRY_ITEM_IDS) {
      const item = REGISTRY[id];
      expect(item.files.length).toBeGreaterThan(0);
      for (const file of item.files) {
        expect(file.target.length).toBeGreaterThan(0);
        expect(file.content.length).toBeGreaterThan(0);
      }
    }
  });

  test("no item's dependencies are scoped @anbase - requiresModules covers that instead", () => {
    // Not every item needs a third-party package: an item whose only imports
    // are @anbase/* packages already guaranteed by its requiresModules (the
    // auth screens, guaranteed @anbase/auth-ui via the `auth` module itself)
    // legitimately has an empty dependencies array.
    for (const id of REGISTRY_ITEM_IDS) {
      for (const dep of REGISTRY[id].dependencies) {
        expect(dep.startsWith("@anbase/")).toBe(false);
      }
    }
  });

  test("every @anbase/* import is a package the item's modules install", () => {
    const installedBy = (moduleId: string) => {
      // A module may spread its installs over several files.
      const dir = join(MODULES_DIR, moduleId);
      const source = readdirSync(dir)
        .filter((name) => name.endsWith(".ts"))
        .map((name) => readFileSync(join(dir, name), "utf8"))
        .join("\n");
      return [
        ...source.matchAll(/anbaseSpec\(\s*(?:"([^"]+)"|([A-Z_]+))\s*\)/g),
      ].map(
        ([, literal, constant]) =>
          literal ?? constantValue(source, constant ?? ""),
      );
    };
    const offenders: string[] = [];
    for (const id of REGISTRY_ITEM_IDS) {
      const item = REGISTRY[id];
      const installed = ["ui", ...(item.requiresModules ?? [])].flatMap(
        installedBy,
      );
      for (const file of item.files) {
        for (const [, pkg] of file.content.matchAll(
          /from "(@anbase\/[a-z-]+)"/g,
        )) {
          if (pkg && !installed.includes(pkg)) offenders.push(`${id}: ${pkg}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("file targets are unique within an item", () => {
    for (const id of REGISTRY_ITEM_IDS) {
      const targets = REGISTRY[id].files.map((f) => f.target);
      expect(new Set(targets).size).toBe(targets.length);
    }
  });
});

describe("registry item source safety", () => {
  /**
   * Same guard as `packages/components/tests/variants.test.ts`, extended to
   * this directory: a class assembled from a variant prefix plus an
   * interpolated constant never appears whole in the copied file, so
   * Tailwind never generates it. Registry item content is stored as an
   * escaped template literal (`\`...\${X}\``), so both the raw and the
   * escaped form need catching.
   */
  test("no registry item builds a class by prefixing an interpolation", () => {
    const root = new URL("../src/registry/items/", import.meta.url);
    const offenders: string[] = [];
    for (const entry of readdirSync(root, { encoding: "utf8" })) {
      if (!entry.endsWith(".ts")) continue;
      const file = new URL(entry, root);
      for (const [index, line] of readFileSync(file, "utf8")
        .split("\n")
        .entries()) {
        if (line.includes(":${") || line.includes(":\\${")) {
          offenders.push(`${entry}:${index + 1}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  /**
   * Every item's file content is authored as an escaped string inside a .ts
   * file, one level removed from the .tsx it becomes once copied - a bad
   * escape (as opposed to a bad interpolation, which the check above covers)
   * would still parse as valid TypeScript here while producing invalid or
   * silently-wrong TSX in the copied file. Bun's own transpiler is the
   * ground truth for "is this valid TSX", not a hand-rolled regex.
   */
  test("every item's file content is syntactically valid TSX", () => {
    const transpiler = new Bun.Transpiler({ loader: "tsx" });
    const offenders: string[] = [];
    for (const id of REGISTRY_ITEM_IDS) {
      for (const file of REGISTRY[id].files) {
        try {
          transpiler.transformSync(file.content);
        } catch (e) {
          offenders.push(`${id} (${file.target}): ${(e as Error).message}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("chart item never reintroduces dangerouslySetInnerHTML for theme CSS", () => {
    const content = REGISTRY.chart.files[0]?.content ?? "";
    expect(content).not.toInclude("dangerouslySetInnerHTML");
  });

  test("chart item's tooltip/legend rows key off the stable series identifier, not the array index", () => {
    const content = REGISTRY.chart.files[0]?.content ?? "";
    expect(content).not.toInclude("key={index}");
  });
});

const MODULES_DIR = join(import.meta.dir, "../src/modules");

function constantValue(source: string, name: string): string {
  const match = source.match(new RegExp(`const ${name} = "([^"]+)"`));
  return match?.[1] ?? name;
}
