import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import * as root from "@anbase/sent-links";
import * as forwardedMethods from "@anbase/sent-links/forwarded-methods";

const IMPORT_SPECIFIER =
  /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g;

async function packagesImportedFrom(entry: string): Promise<string[]> {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (file === undefined) break;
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

describe("@anbase/sent-links/forwarded-methods", () => {
  test("exports the same defaults the root entry exports", () => {
    expect(forwardedMethods.DEFAULT_FORWARDED_METHODS).toBe(
      root.DEFAULT_FORWARDED_METHODS,
    );
    expect(forwardedMethods.DEFAULT_PROBE_METHODS).toBe(
      root.DEFAULT_PROBE_METHODS,
    );
    expect(forwardedMethods.DEFAULT_FORWARDED_METHODS).toEqual(["GET", "POST"]);
    expect(forwardedMethods.DEFAULT_PROBE_METHODS).toEqual(["HEAD"]);
  });

  test("its built module graph imports no package, so @anbase/reverse-proxy never loads", async () => {
    const entry = Bun.resolveSync(
      "@anbase/sent-links/forwarded-methods",
      import.meta.dir,
    );
    expect(entry.endsWith(join("dist", "forwarded-methods.js"))).toBe(true);
    expect(await packagesImportedFrom(entry)).toEqual([]);
    const rootEntry = Bun.resolveSync("@anbase/sent-links", import.meta.dir);
    expect(await packagesImportedFrom(rootEntry)).toContain(
      "@anbase/reverse-proxy",
    );
  });
});
