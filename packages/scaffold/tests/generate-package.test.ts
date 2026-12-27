import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generatePackage,
  InvalidPackageNameError,
  PackageAlreadyExistsError,
} from "../src/generate-package";

let repoRoot: string;

beforeEach(() => {
  repoRoot = mkdtempSync(join(tmpdir(), "anbase-scaffold-generate-"));
  mkdirSync(join(repoRoot, "packages"), { recursive: true });
  writeFileSync(join(repoRoot, "LICENSE"), "licence text\n");
});

afterEach(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

describe("generatePackage", () => {
  test("dry run reports the file set without touching disk", async () => {
    const result = await generatePackage({
      name: "widgets",
      description: "Widget things.",
      repoRoot,
      dryRun: true,
    });

    expect(result.written).toBe(false);
    expect(result.packageDir).toBe(join(repoRoot, "packages", "widgets"));
    expect(result.files.map((f) => f.path).sort()).toEqual(
      [
        join(result.packageDir, "LICENSE"),
        join(result.packageDir, "package.json"),
        join(result.packageDir, "src", "index.ts"),
        join(result.packageDir, "tsconfig.build.json"),
        join(result.packageDir, "tsconfig.json"),
        join(result.packageDir, "turbo.json"),
      ].sort(),
    );
    expect(existsSync(result.packageDir)).toBe(false);
  });

  test("turbo.json makes the build hash the package's own skill only", async () => {
    const result = await generatePackage({
      name: "widgets",
      description: "Widget things.",
      repoRoot,
      dryRun: true,
    });

    const turbo = JSON.parse(
      result.files.find((f) => f.path.endsWith("turbo.json"))?.content ?? "{}",
    );
    expect(turbo.extends).toEqual(["//"]);
    expect(turbo.tasks.build.inputs).toEqual([
      "$TURBO_EXTENDS$",
      "$TURBO_ROOT$/plugins/anbase-kit/skills/anbase-widgets/SKILL.md",
    ]);
  });

  test("package.json content matches the repo's convention", async () => {
    writeFileSync(
      join(repoRoot, "package.json"),
      JSON.stringify({ name: "anbase", repository: "github:acme/kit" }),
    );
    const result = await generatePackage({
      name: "widgets",
      description: "Widget things.",
      repoRoot,
      dryRun: true,
    });

    const pkgFile = result.files.find((f) => f.path.endsWith("package.json"));
    const pkg = JSON.parse(pkgFile?.content ?? "{}");

    expect(pkg).toEqual({
      name: "@anbase/widgets",
      version: "0.1.0",
      description: "Widget things.",
      type: "module",
      license: "Apache-2.0",
      main: "./dist/index.js",
      types: "./dist/index.d.ts",
      exports: {
        ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      },
      files: ["dist"],
      sideEffects: false,
      scripts: {
        typecheck: "tsc --noEmit",
        build: "bash ../../scripts/build-package.sh .",
      },
      devDependencies: { "@anbase/config": "workspace:*" },
      repository: {
        type: "git",
        url: "git+https://github.com/acme/kit.git",
        directory: "packages/widgets",
      },
      publishConfig: { access: "public" },
    });
  });

  test("tsconfig.json extends the shared base config", async () => {
    const result = await generatePackage({
      name: "widgets",
      description: "Widget things.",
      repoRoot,
      dryRun: true,
    });

    const tsconfig = JSON.parse(
      result.files.find((f) => f.path.endsWith("tsconfig.json"))?.content ??
        "{}",
    );
    expect(tsconfig.extends).toBe("@anbase/config/tsconfig/base.json");
    expect(tsconfig.include).toEqual(["src/**/*", "tests/**/*"]);
  });

  test("rejects an invalid package name", async () => {
    await expect(
      generatePackage({
        name: "Widgets_v2",
        description: "bad name",
        repoRoot,
        dryRun: true,
      }),
    ).rejects.toBeInstanceOf(InvalidPackageNameError);
  });

  test("refuses to generate over an existing package directory", async () => {
    mkdirSync(join(repoRoot, "packages", "widgets"), { recursive: true });

    await expect(
      generatePackage({
        name: "widgets",
        description: "Widget things.",
        repoRoot,
        dryRun: true,
      }),
    ).rejects.toBeInstanceOf(PackageAlreadyExistsError);
  });
});

describe("generatePackage runs its install and checks through the given exec", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "anbase-scaffold-generate-exec-"));
    mkdirSync(join(root, "packages"), { recursive: true });
    writeFileSync(join(root, "LICENSE"), "licence text\n");
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("every post-write command goes to the injected exec", async () => {
    const calls: string[] = [];
    await generatePackage({
      name: "widgets",
      description: "Widget things.",
      repoRoot: root,
      exec: async (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });
    expect(calls).toEqual([
      "bun install",
      "bunx tsc --noEmit",
      "bun run check:boundary",
      `bunx @biomejs/biome check --write ${join(root, "packages", "widgets")}`,
    ]);
  });
});
