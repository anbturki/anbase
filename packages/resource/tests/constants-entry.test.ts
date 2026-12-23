import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import * as root from "@anbase/resource";
import * as constants from "@anbase/resource/constants";

const IMPORT_SPECIFIER =
  /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g;

async function packagesImportedFrom(entry: string): Promise<string[]> {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length) {
    const file = pending.pop();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    const source = await Bun.file(file).text();
    for (const [, from, dynamic] of source.matchAll(IMPORT_SPECIFIER)) {
      const specifier = from ?? dynamic ?? "";
      if (specifier.startsWith(".")) {
        pending.push(join(dirname(file), specifier));
      } else {
        packages.add(specifier);
      }
    }
  }
  return [...packages];
}

describe("@anbase/resource/constants", () => {
  test("exports the closed sets and defaults the root entry exports", () => {
    expect(constants.RESOURCE_OPERATIONS).toBe(root.RESOURCE_OPERATIONS);
    expect(constants.ROUTE_GUARDS).toBe(root.ROUTE_GUARDS);
    expect(constants.RESOURCE_PAGE_SIZE).toEqual({ default: 20, max: 100 });
  });

  test("its built module graph imports no package, so a generator can bundle it", async () => {
    const entry = Bun.resolveSync(
      "@anbase/resource/constants",
      import.meta.dir,
    );
    expect(entry.endsWith(join("dist", "constants.js"))).toBe(true);
    expect(await packagesImportedFrom(entry)).toEqual([]);
  });
});
