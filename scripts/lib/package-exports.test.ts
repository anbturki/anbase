import { describe, expect, test } from "bun:test";
import {
  exportTargets,
  isJsTarget,
  isTypesTarget,
  type PackageManifest,
} from "./package-exports";
import { plainEntries, ROOT_SOURCE } from "./plain-entries";

function files(manifest: PackageManifest["exports"]) {
  return exportTargets(manifest).map(({ subpath, conditions, file }) => ({
    subpath,
    conditions: conditions.join(">"),
    file,
  }));
}

describe("exportTargets", () => {
  test("walks nested conditions and fallback arrays, skipping null subpaths", () => {
    expect(
      files({
        ".": {
          import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
          require: ["./dist/index.cjs", "./dist/fallback.cjs"],
        },
        "./private": null,
      }),
    ).toEqual([
      { subpath: ".", conditions: "import>types", file: "./dist/index.d.ts" },
      { subpath: ".", conditions: "import>default", file: "./dist/index.js" },
      { subpath: ".", conditions: "require", file: "./dist/index.cjs" },
      { subpath: ".", conditions: "require", file: "./dist/fallback.cjs" },
    ]);
  });

  test("reads string, array and condition-only sugar as the root subpath", () => {
    expect(files("./dist/index.js")).toEqual([
      { subpath: ".", conditions: "", file: "./dist/index.js" },
    ]);
    expect(files(["./dist/index.js"])).toEqual([
      { subpath: ".", conditions: "", file: "./dist/index.js" },
    ]);
    expect(
      files({ types: "./dist/index.d.ts", default: "./dist/index.js" }),
    ).toEqual([
      { subpath: ".", conditions: "types", file: "./dist/index.d.ts" },
      { subpath: ".", conditions: "default", file: "./dist/index.js" },
    ]);
    expect(files(undefined)).toEqual([]);
  });

  test("tells types targets from JS targets at any depth", () => {
    const targets = exportTargets({
      ".": { node: { types: "./dist/a.d.ts", default: "./dist/a.js" } },
      "./css": "./tokens.css",
    });
    expect(targets.filter(isTypesTarget).map((t) => t.file)).toEqual([
      "./dist/a.d.ts",
    ]);
    expect(targets.filter(isJsTarget).map((t) => t.file)).toEqual([
      "./dist/a.js",
    ]);
  });
});

describe("plainEntries", () => {
  const present = new Set([ROOT_SOURCE, "./src/levels.ts"]);
  const exists = (source: string) => present.has(source);

  test("maps each default ./dist/<p>.js target to ./src/<p>.ts, root first", () => {
    expect(
      plainEntries(
        {
          name: "p",
          exports: {
            "./levels": {
              types: "./dist/levels.d.ts",
              default: "./dist/levels.js",
            },
            ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
            "./tokens.css": "./tokens.css",
          },
        },
        exists,
      ),
    ).toEqual({ sources: [ROOT_SOURCE, "./src/levels.ts"], problems: [] });
  });

  test("builds the root entry when exports is absent or sugar", () => {
    expect(plainEntries({ name: "p" }, exists).sources).toEqual([ROOT_SOURCE]);
    expect(
      plainEntries({ name: "p", exports: "./dist/index.js" }, exists),
    ).toEqual({ sources: [ROOT_SOURCE], problems: [] });
  });

  test("reports every target it cannot build", () => {
    const { problems } = plainEntries(
      {
        name: "p",
        exports: {
          ".": "./dist/index.js",
          "./esm": { import: "./dist/esm.js" },
          "./lib": "./lib/lib.js",
          "./up": "./dist/../outside.js",
          "./missing": "./dist/missing.js",
          "./many/*": "./dist/many/*.js",
        },
      },
      exists,
    );
    expect(problems).toEqual([
      './esm > import: ./dist/esm.js is not a ./dist/<name>.js target under "default"',
      './lib: ./lib/lib.js is not a ./dist/<name>.js target under "default"',
      './up: ./dist/../outside.js leaves the package with ".."',
      "./many/*: wildcard subpaths are not supported, list each entry",
      "./src/missing.ts: no source file for an exported dist entry",
    ]);
  });
});
