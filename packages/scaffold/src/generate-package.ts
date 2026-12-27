import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { exec } from "./exec";
import { ensureDir, exists, write } from "./files";
import { type PackageRepository, packageRepository } from "./repository";

const LICENSE_FILE = "LICENSE";

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export class InvalidPackageNameError extends Error {
  constructor(readonly invalidName: string) {
    super(
      `Invalid package name: "${invalidName}" - must be lowercase, start with a letter, and contain only letters, digits, and hyphens (e.g. "rate-limit").`,
    );
    this.name = "InvalidPackageNameError";
  }
}

export class PackageAlreadyExistsError extends Error {
  constructor(readonly packageDir: string) {
    super(`Package already exists: ${packageDir}`);
    this.name = "PackageAlreadyExistsError";
  }
}

export interface GeneratePackageOptions {
  /** kebab-case, becomes @anbase/<name> */
  name: string;
  description: string;
  /** Absolute path to the anbase repo root. */
  repoRoot: string;
  dryRun?: boolean;
  /** Runs the post-write install and checks; the default inherits the caller's stdout. */
  exec?: typeof exec;
}

export interface GeneratedFile {
  /** Absolute path. */
  path: string;
  content: string;
}

export interface GeneratePackageResult {
  packageDir: string;
  /** Every file that was (or would be) written, in both dry-run and real runs. */
  files: GeneratedFile[];
  written: boolean;
}

function packageJsonContent(
  name: string,
  description: string,
  repository: PackageRepository | undefined,
): string {
  const pkg = {
    name: `@anbase/${name}`,
    version: "0.1.0",
    description,
    type: "module",
    license: "Apache-2.0",
    main: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        default: "./dist/index.js",
      },
    },
    files: ["dist"],
    sideEffects: false,
    scripts: {
      typecheck: "tsc --noEmit",
      build: "bash ../../scripts/build-package.sh .",
    },
    devDependencies: {
      "@anbase/config": "workspace:*",
    },
    repository,
    publishConfig: { access: "public" },
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

const TSCONFIG_JSON = `${JSON.stringify(
  {
    extends: "@anbase/config/tsconfig/base.json",
    compilerOptions: { types: ["bun"] },
    include: ["src/**/*", "tests/**/*"],
  },
  null,
  2,
)}\n`;

const TSCONFIG_BUILD_JSON = `${JSON.stringify(
  {
    extends: "./tsconfig.json",
    compilerOptions: {
      noEmit: false,
      declaration: true,
      declarationMap: false,
      emitDeclarationOnly: true,
      outDir: "dist",
      rootDir: "src",
    },
    include: ["src/**/*"],
  },
  null,
  2,
)}\n`;

/**
 * The package's own turbo.json: its build also hashes the package's skill,
 * which the build writes into `dist/docs`, and no other package's.
 */
export function packageTurboJson(name: string): string {
  return `${JSON.stringify(
    {
      $schema: "https://turborepo.dev/schema.json",
      extends: ["//"],
      tasks: {
        build: {
          inputs: [
            "$TURBO_EXTENDS$",
            `$TURBO_ROOT$/plugins/anbase-kit/skills/anbase-${name}/SKILL.md`,
          ],
        },
      },
    },
    null,
    2,
  )}\n`;
}

const INDEX_TS = "// nothing exported yet\n";

function buildFiles(
  packageDir: string,
  name: string,
  description: string,
  license: string,
  repository: PackageRepository | undefined,
): GeneratedFile[] {
  return [
    {
      path: join(packageDir, "package.json"),
      content: packageJsonContent(name, description, repository),
    },
    { path: join(packageDir, LICENSE_FILE), content: license },
    { path: join(packageDir, "tsconfig.json"), content: TSCONFIG_JSON },
    {
      path: join(packageDir, "tsconfig.build.json"),
      content: TSCONFIG_BUILD_JSON,
    },
    { path: join(packageDir, "turbo.json"), content: packageTurboJson(name) },
    { path: join(packageDir, "src", "index.ts"), content: INDEX_TS },
  ];
}

export async function generatePackage(
  opts: GeneratePackageOptions,
): Promise<GeneratePackageResult> {
  if (!NAME_PATTERN.test(opts.name)) {
    throw new InvalidPackageNameError(opts.name);
  }

  const packageDir = join(opts.repoRoot, "packages", opts.name);
  if (await exists(packageDir)) {
    throw new PackageAlreadyExistsError(packageDir);
  }

  const license = await readFile(join(opts.repoRoot, LICENSE_FILE), "utf8");
  const repository = await packageRepository(
    opts.repoRoot,
    `packages/${opts.name}`,
  );
  const files = buildFiles(
    packageDir,
    opts.name,
    opts.description,
    license,
    repository,
  );

  if (opts.dryRun) {
    return { packageDir, files, written: false };
  }

  for (const file of files) {
    await ensureDir(join(file.path, ".."));
    await write(file.path, file.content);
  }

  const run = opts.exec ?? exec;
  await run("bun", ["install"], { cwd: opts.repoRoot });
  await run("bunx", ["tsc", "--noEmit"], { cwd: packageDir });
  await run("bun", ["run", "check:boundary"], { cwd: opts.repoRoot });
  await run("bunx", ["@biomejs/biome", "check", "--write", packageDir], {
    cwd: opts.repoRoot,
  });

  return { packageDir, files, written: true };
}
