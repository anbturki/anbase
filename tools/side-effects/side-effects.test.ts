import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSideEffects, VIOLATION_KIND } from "./check";

const SCOPE = "@anbase";
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixtureDirs(members: Record<string, Record<string, unknown>>) {
  const repoRoot = mkdtempSync(join(tmpdir(), "side-effects-"));
  created.push(repoRoot);
  const packagesDir = join(repoRoot, "packages");
  for (const [dir, manifest] of Object.entries(members)) {
    mkdirSync(join(packagesDir, dir), { recursive: true });
    writeFileSync(
      join(packagesDir, dir, "package.json"),
      JSON.stringify({ version: "0.1.0", files: ["dist"], ...manifest }),
    );
  }
  return { repoRoot, packagesDir };
}

function fixture(members: Record<string, Record<string, unknown>>) {
  const { repoRoot, packagesDir } = fixtureDirs(members);
  return checkSideEffects({ repoRoot, packagesDir, scope: SCOPE });
}

describe("checkSideEffects", () => {
  test("passes false and a list of shipped files", () => {
    expect(
      fixture({
        errors: { name: "@anbase/errors", sideEffects: false },
        ui: {
          name: "@anbase/ui",
          files: ["dist", "tokens.css"],
          sideEffects: ["./tokens.css", "./dist/register.js"],
        },
      }),
    ).toEqual([]);
  });

  test("ignores packages outside the scope", () => {
    expect(fixture({ site: { name: "site" } })).toEqual([]);
  });

  test("reports a package with no sideEffects field", () => {
    const violations = fixture({ errors: { name: "@anbase/errors" } });
    expect(violations.map((v) => v.kind)).toEqual([VIOLATION_KIND.missing]);
    expect(violations[0]?.detail).toStartWith("packages/errors/package.json");
    expect(violations[0]?.fix).toContain("bun pm pkg set sideEffects=false");
  });

  test.each([
    ["true", true],
    ["an empty list", []],
    ["a string", "./dist/index.js"],
  ])("reports %s as invalid", (_label, sideEffects) => {
    expect(
      fixture({ errors: { name: "@anbase/errors", sideEffects } }).map(
        (v) => v.kind,
      ),
    ).toEqual([VIOLATION_KIND.invalid]);
  });

  test.each(["dist/index.js", "*.css", "./../outside.js"])(
    "reports %s as not package-relative",
    (entry) => {
      expect(
        fixture({
          errors: { name: "@anbase/errors", sideEffects: [entry] },
        }).map((v) => v.kind),
      ).toEqual([VIOLATION_KIND.invalid]);
    },
  );

  test("reports an entry the tarball does not ship", () => {
    const violations = fixture({
      ui: { name: "@anbase/ui", sideEffects: ["./tokens.css"] },
    });
    expect(violations.map((v) => v.kind)).toEqual([
      VIOLATION_KIND.outsideFiles,
    ]);
  });

  test("allows any entry when the manifest has no files field", () => {
    expect(
      fixture({
        errors: {
          name: "@anbase/errors",
          files: undefined,
          sideEffects: ["./dist/register.js"],
        },
      }),
    ).toEqual([]);
  });

  test("throws instead of silently skipping an in-scope package with no version", () => {
    const { repoRoot, packagesDir } = fixtureDirs({
      errors: { name: "@anbase/errors", version: undefined },
    });
    expect(() =>
      checkSideEffects({ repoRoot, packagesDir, scope: SCOPE }),
    ).toThrow(/could not read it/);
  });

  test("throws instead of silently skipping unparseable JSON", () => {
    const { repoRoot, packagesDir } = fixtureDirs({});
    mkdirSync(join(packagesDir, "broken"), { recursive: true });
    writeFileSync(
      join(packagesDir, "broken", "package.json"),
      '{"name":"@anbase/broken","version":"0.1.0",}',
    );
    expect(() =>
      checkSideEffects({ repoRoot, packagesDir, scope: SCOPE }),
    ).toThrow();
  });
});
