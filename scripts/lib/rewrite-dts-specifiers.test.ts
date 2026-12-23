import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { rewriteDtsSpecifiers } from "./rewrite-dts-specifiers";

describe("rewriteDtsSpecifiers", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-rewrite-dts-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function put(relative: string, content: string): void {
    const path = join(dir, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }

  test("rewrites an export specifier to its emitted .js sibling", () => {
    put("bar.d.ts", "export declare const bar: number;\n");
    const path = join(dir, "index.d.ts");
    const source = 'export { bar } from "./bar";\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      'export { bar } from "./bar.js";\n',
    );
  });

  test("rewrites an import() type specifier to its emitted .js sibling", () => {
    put("baz.d.ts", "export declare const baz: number;\n");
    const path = join(dir, "index.d.ts");
    const source = 'export type Baz = import("./baz").Baz;\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      'export type Baz = import("./baz.js").Baz;\n',
    );
  });

  test("rewrites a specifier resolving to a directory's index", () => {
    put("sub/index.d.ts", "export declare const sub: number;\n");
    const path = join(dir, "index.d.ts");
    const source = 'export { sub } from "./sub";\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      'export { sub } from "./sub/index.js";\n',
    );
  });

  test("rewrites export * and a side-effect import", () => {
    put("bar.d.ts", "export declare const bar: number;\n");
    put("baz.d.ts", "export declare const baz: number;\n");
    const path = join(dir, "index.d.ts");
    const source = 'export * from "./bar";\nimport "./baz";\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      'export * from "./bar.js";\nimport "./baz.js";\n',
    );
  });

  test("rewrites import x = require(...) and an ambient module augmentation", () => {
    put("legacy.d.ts", "export declare const legacy: number;\n");
    put("ambient.d.ts", "export declare const ambient: number;\n");
    const path = join(dir, "index.d.ts");
    const source =
      'import x = require("./legacy");\ndeclare module "./ambient" {\n  export const y: number;\n}\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      'import x = require("./legacy.js");\ndeclare module "./ambient.js" {\n  export const y: number;\n}\n',
    );
  });

  // tsc keeps a JSDoc comment verbatim in the emitted .d.ts, and a comment
  // never resolves to a real file - the regex this replaced matched inside it.
  test("leaves a specifier-shaped string inside a JSDoc comment unchanged", () => {
    const path = join(dir, "types.d.ts");
    const source =
      '/** One `export { ... } from "./module"` group of a package\'s root entry. */\nexport interface Foo {}\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(source);
  });

  test("leaves a specifier-shaped string literal type unchanged", () => {
    const path = join(dir, "types.d.ts");
    const source = "export type X = 'from \"./notreal\"';\n";
    expect(rewriteDtsSpecifiers(path, source)).toBe(source);
  });

  test("leaves an unresolvable comment alone next to a real, resolvable import", () => {
    put("bar.d.ts", "export declare const bar: number;\n");
    const path = join(dir, "index.d.ts");
    const source =
      '/** See also import("./nonexistent") */\nexport { bar } from "./bar";\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(
      '/** See also import("./nonexistent") */\nexport { bar } from "./bar.js";\n',
    );
  });

  test("throws naming the file and the specifier when a real import does not resolve", () => {
    const path = join(dir, "index.d.ts");
    const source = 'export { missing } from "./missing";\n';
    try {
      rewriteDtsSpecifiers(path, source);
      throw new Error("expected rewriteDtsSpecifiers to throw");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).toContain(path);
      expect(message).toContain('cannot resolve "./missing"');
    }
  });

  test("leaves a bare package specifier unchanged", () => {
    const path = join(dir, "index.d.ts");
    const source = 'export { thing } from "a-package";\n';
    expect(rewriteDtsSpecifiers(path, source)).toBe(source);
  });

  test("is a no-op for text with no specifiers at all", () => {
    const path = join(dir, "index.d.ts");
    const source = "export interface Foo {}\n";
    expect(rewriteDtsSpecifiers(path, source)).toBe(source);
  });
});

describe("rewrite-dts-specifiers.ts on a real build", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-rewrite-dts-cli-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function put(relative: string, content: string): void {
    const path = join(dir, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }

  test("rewrites a real specifier and leaves a comment that only looks like one", () => {
    put("dist/bar.js", "export const bar = 1;\n");
    put("dist/bar.d.ts", "export declare const bar: number;\n");
    put(
      "dist/index.d.ts",
      '/** One `export { ... } from "./module"` group. */\nexport { bar } from "./bar";\n',
    );
    const repo = join(import.meta.dir, "..", "..");
    const result = Bun.spawnSync(
      [
        process.execPath,
        join(repo, "scripts/rewrite-dts-specifiers.ts"),
        join(dir, "dist"),
      ],
      { cwd: repo, stdout: "pipe", stderr: "pipe" },
    );
    expect(result.exitCode).toBe(0);
    const rewritten = readFileSync(join(dir, "dist/index.d.ts"), "utf8");
    expect(rewritten).toBe(
      '/** One `export { ... } from "./module"` group. */\nexport { bar } from "./bar.js";\n',
    );
  });
});
