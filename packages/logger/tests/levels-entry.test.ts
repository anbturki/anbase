import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import * as root from "@anbase/logger";
import * as levels from "@anbase/logger/levels";

const IMPORT_SPECIFIER = /\bfrom\s*"([^"]+)"|\bimport\s*\(?\s*"([^"]+)"/g;

async function packagesImportedFrom(entry: string): Promise<string[]> {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const pending = [entry];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) continue;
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

describe("@anbase/logger/levels", () => {
  test("exports the level set the root entry exports", () => {
    expect(levels.LOG_LEVELS).toBe(root.LOG_LEVELS);
    expect(levels.isLogLevel).toBe(root.isLogLevel);
    expect(levels.DEFAULT_LOG_LEVEL).toBe(root.DEFAULT_LOG_LEVEL);
    expect(levels.DEFAULT_LOG_LEVEL).toBe("info");
    expect(levels.isLogLevel("trace")).toBe(true);
    expect(levels.isLogLevel("verbose")).toBe(false);
  });

  test("its built module graph imports no package, so pino never loads", async () => {
    const entry = Bun.resolveSync("@anbase/logger/levels", import.meta.dir);
    expect(entry.endsWith(join("dist", "levels.js"))).toBe(true);
    expect(await packagesImportedFrom(entry)).toEqual([]);
    const rootEntry = Bun.resolveSync("@anbase/logger", import.meta.dir);
    expect(await packagesImportedFrom(rootEntry)).toContain("pino");
  });
});
