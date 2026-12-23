import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanBoundaries, type Violation } from "./scan";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixture(files: Record<string, string>): Violation[] {
  const repoRoot = mkdtempSync(join(tmpdir(), "anbase-boundary-"));
  created.push(repoRoot);
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolute = join(repoRoot, relativePath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, contents, "utf8");
  }
  return scanBoundaries({
    repoRoot,
    packagesDir: join(repoRoot, "packages"),
  }).violations;
}

function manifest(name: string, declared: Record<string, string> = {}): string {
  return JSON.stringify({ name, dependencies: declared });
}

const CLEAN_PACKAGE = {
  "packages/thing/package.json": manifest("@anbase/thing", { pino: "^10" }),
  "packages/thing/src/index.ts": [
    'import { pino } from "pino";',
    'import { readFileSync } from "node:fs";',
    'import { helper } from "./helper";',
    "export const logger = pino({ name: helper(readFileSync) });",
  ].join("\n"),
  "packages/thing/src/helper.ts":
    "export const helper = (x: unknown) => String(x);",
};

describe("a package that respects the boundary", () => {
  test("produces no violations", () => {
    expect(fixture(CLEAN_PACKAGE)).toEqual([]);
  });
});

describe("each violation kind fires", () => {
  test("an import of a product scope", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/src/bad.ts": 'export { voice } from "@acme/voice";',
    });
    expect(violations.map((v) => v.kind)).toContain("foreign-scope-import");
  });

  test("a declared dependency on a product scope", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/package.json": manifest("@anbase/thing", {
        pino: "^10",
        "@acme/billing": "^1",
      }),
    });
    expect(violations.map((v) => v.kind)).toContain("foreign-scope-dependency");
  });

  test("a relative import that leaves the package", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/other/package.json": manifest("@anbase/other"),
      "packages/other/src/index.ts": "export const other = 1;",
      "packages/thing/src/bad.ts": 'export * from "../../other/src/index";',
    });
    expect(violations.map((v) => v.kind)).toContain("escapes-package");
  });

  test("a relative import that leaves the repo", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/src/bad.ts":
        'export * from "../../../../platform/control-plane/api/src/app";',
    });
    expect(violations.map((v) => v.kind)).toContain("escapes-repo");
  });

  test("an import of a package the manifest does not declare", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/src/bad.ts": 'export { z } from "zod";',
    });
    expect(violations.map((v) => v.kind)).toContain("undeclared-dependency");
  });

  test("a product term in an identifier", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/src/bad.ts": "export const activeStorefronts = [];",
    });
    expect(violations.map((v) => v.kind)).toContain("product-vocabulary");
  });
});

describe("what the check deliberately allows", () => {
  test("a node builtin needs no declaration", () => {
    const violations = fixture({
      "packages/thing/package.json": manifest("@anbase/thing"),
      "packages/thing/src/index.ts": 'export * from "node:crypto";',
    });
    expect(violations).toEqual([]);
  });

  test("a package may import itself by name", () => {
    const violations = fixture({
      "packages/thing/package.json": manifest("@anbase/thing"),
      "packages/thing/src/index.ts": 'export * from "@anbase/thing";',
    });
    expect(violations).toEqual([]);
  });

  test("an exempted term in an exempted package is not a hit", () => {
    const violations = fixture({
      "packages/scaffold/package.json": manifest("@anbase/scaffold"),
      "packages/scaffold/src/index.ts":
        'export const dep = "@anbase/env@workspace:*";',
    });
    expect(violations).toEqual([]);
  });

  test("an exempted term still fires outside the exempted package", () => {
    const violations = fixture({
      "packages/thing/package.json": manifest("@anbase/thing"),
      "packages/thing/src/index.ts":
        'export const dep = "@anbase/env@workspace:*";',
    });
    expect(violations.map((v) => v.kind)).toContain("product-vocabulary");
  });

  test("a non-exempted term still fires inside an exempted package", () => {
    const violations = fixture({
      "packages/scaffold/package.json": manifest("@anbase/scaffold"),
      "packages/scaffold/src/index.ts": "export const activeStorefronts = [];",
    });
    expect(violations.map((v) => v.kind)).toContain("product-vocabulary");
  });

  test("a word that merely contains a product term is not a hit", () => {
    const violations = fixture({
      "packages/thing/package.json": manifest("@anbase/thing"),
      "packages/thing/src/index.ts":
        "export const callback = (fn: () => void) => fn.call(null);",
    });
    expect(violations).toEqual([]);
  });
});

describe("reporting", () => {
  test("names the offending file and the specifier", () => {
    const violations = fixture({
      ...CLEAN_PACKAGE,
      "packages/thing/src/bad.ts": 'export { voice } from "@acme/voice";',
    });
    const found = violations.find((v) => v.kind === "foreign-scope-import");
    expect(found?.file).toBe("packages/thing/src/bad.ts");
    expect(found?.detail).toInclude("@acme/voice");
  });
});
