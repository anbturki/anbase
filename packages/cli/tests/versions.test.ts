import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ANBASE_DEP_VERSIONS, anbaseSpec } from "../src/versions";

const MODULES_DIR = resolve(import.meta.dir, "../src/modules");
const REGISTRY_ITEMS_DIR = resolve(import.meta.dir, "../src/registry/items");

// The second argument of a ctx.bunAdd / ctx.bunAddDev call: the package list.
const INSTALL_CALL = /ctx\.bunAdd(?:Dev)?\(\s*[^,]+,\s*\[([\s\S]*?)\]\s*\)/g;
// A registry item's own `dependencies: [...]` field - invisible to
// INSTALL_CALL since it's data consumed by the component command, not a
// direct ctx.bunAdd call site.
const DEPENDENCIES_FIELD = /dependencies:\s*\[([\s\S]*?)\]/g;
const WRAPPED_SPEC = /anbaseSpec\(\s*"[^"]+"\s*\)/g;
const BARE_ANBASE = /"@anbase\/[^"]*"/g;

async function moduleSources(): Promise<Array<[string, string]>> {
  const entries = await readdir(MODULES_DIR, { withFileTypes: true });
  const sources: Array<[string, string]> = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const path = join(MODULES_DIR, entry.name, "index.ts");
    sources.push([entry.name, await Bun.file(path).text()]);
  }
  return sources;
}

async function registryItemSources(): Promise<Array<[string, string]>> {
  const entries = await readdir(REGISTRY_ITEMS_DIR, { withFileTypes: true });
  const sources: Array<[string, string]> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const path = join(REGISTRY_ITEMS_DIR, entry.name);
    sources.push([entry.name, await Bun.file(path).text()]);
  }
  return sources;
}

function bareAnbaseOffenders(fieldValue: string): string[] {
  const args = fieldValue.replace(WRAPPED_SPEC, "");
  return [...args.matchAll(BARE_ANBASE)].map((m) => m[0]);
}

describe("anbase dependency pinning", () => {
  test("anbaseSpec produces a caret range, which stops at the next 0.x minor", () => {
    expect(anbaseSpec("@anbase/elysia")).toBe(
      `@anbase/elysia@${ANBASE_DEP_VERSIONS["@anbase/elysia"]}`,
    );
    expect(anbaseSpec("@anbase/elysia")).toContain("@^0.");
  });

  test("no module installs a bare @anbase/* spec", async () => {
    const offenders: string[] = [];
    for (const [id, source] of await moduleSources()) {
      for (const call of source.matchAll(INSTALL_CALL)) {
        for (const bare of bareAnbaseOffenders(call[1] ?? "")) {
          offenders.push(`${id}: ${bare}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("no registry item declares a bare @anbase/* spec in dependencies", async () => {
    const offenders: string[] = [];
    for (const [id, source] of await registryItemSources()) {
      for (const field of source.matchAll(DEPENDENCIES_FIELD)) {
        for (const bare of bareAnbaseOffenders(field[1] ?? "")) {
          offenders.push(`${id}: ${bare}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the scan actually catches a bare spec", () => {
    const sample = `await ctx.bunAdd(dir, [anbaseSpec("@anbase/db"), "@anbase/env"]);`;
    const args = [...sample.matchAll(INSTALL_CALL)][0]?.[1] ?? "";
    expect(bareAnbaseOffenders(args)).toEqual(['"@anbase/env"']);
  });

  test("the registry scan actually catches a bare spec", () => {
    const sample = `dependencies: [anbaseSpec("@anbase/table"), "@anbase/env"],`;
    const field = [...sample.matchAll(DEPENDENCIES_FIELD)][0]?.[1] ?? "";
    expect(bareAnbaseOffenders(field)).toEqual(['"@anbase/env"']);
  });
});
