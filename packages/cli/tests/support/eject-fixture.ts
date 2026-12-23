import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import {
  exec,
  newManifest,
  OWNERSHIP_MODE,
  type UpgradeExec,
  writeManifest,
} from "@anbase/scaffold";

export const PKG = "@anbase/errors";
export const BASE_VERSION = "0.3.2";
export const COPY_DIR = "packages/anbase-errors";
export const LATEST = "0.4.0";
export const OK = { stdout: "", stderr: "", exitCode: 0 };

const IDENTITY = {
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
};

export function useGitIdentity(): void {
  Object.assign(process.env, IDENTITY);
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd, silent: true })).stdout.trim();
}

export function errorsManifest(version: string) {
  return {
    name: PKG,
    type: "module",
    private: true,
    version,
    main: "./dist/index.js",
    types: "./dist/index.d.ts",
    scripts: {
      typecheck: "tsc --noEmit",
      build: "bash ../../scripts/build-package.sh .",
    },
    devDependencies: { "@anbase/config": "workspace:*" },
    exports: {
      ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    },
    files: ["dist"],
  };
}

export const SOURCE = `export class AppError extends Error {}\n\nexport function describe(error: AppError): string {\n  return error.message;\n}\n`;

/** A tiny anbase repository: `packages/errors` released and tagged as 0.3.2, then 0.4.0 without the project's change. */
export async function createUpstream(root: string): Promise<string> {
  const repo = join(root, "anbase");
  writeText(join(repo, ".gitignore"), "node_modules\ndist\n");
  writeText(join(repo, "README.md"), "anbase\n");
  writeJson(
    join(repo, "packages/errors/package.json"),
    errorsManifest(BASE_VERSION),
  );
  writeText(join(repo, "packages/errors/src/index.ts"), SOURCE);
  writeText(join(repo, "packages/other/src/index.ts"), "export {};\n");
  await git(repo, "init", "--quiet", "--initial-branch=main");
  await release(repo, BASE_VERSION);
  writeJson(join(repo, "packages/errors/package.json"), errorsManifest(LATEST));
  writeText(join(repo, "packages/errors/README.md"), "errors\n");
  await release(repo, LATEST);
  return repo;
}

export async function release(repo: string, version: string): Promise<void> {
  await git(repo, "add", "--all");
  await git(repo, "commit", "--quiet", "--message", `release ${version}`);
  await git(repo, "tag", "-a", `${PKG}@${version}`, "-m", `${PKG}@${version}`);
}

/** A consumer project with `@anbase/errors@0.3.2` installed from a registry. */
export async function createProject(root: string): Promise<string> {
  const cwd = join(root, "project");
  writeJson(join(cwd, "package.json"), {
    name: "app",
    private: true,
    workspaces: ["apps/*", "packages/*"],
  });
  writeJson(join(cwd, "apps/backend/package.json"), {
    name: "@app/backend",
    dependencies: { [PKG]: `^${BASE_VERSION}` },
  });
  writeText(
    join(cwd, "apps/backend/src/index.ts"),
    `import { AppError } from "${PKG}";\nexport const e = new AppError();\n`,
  );
  writeText(
    join(cwd, "bun.lock"),
    `{\n  "lockfileVersion": 1,\n  "packages": {\n    "${PKG}": ["${PKG}@${BASE_VERSION}", "", {}, "sha512-fixture=="],\n  },\n}\n`,
  );
  const published = {
    ...errorsManifest(BASE_VERSION),
    devDependencies: { "@anbase/config": "0.2.0" },
  };
  writeJson(join(cwd, `node_modules/${PKG}/package.json`), published);
  writeText(
    join(cwd, `node_modules/${PKG}/dist/index.js`),
    "export class AppError extends Error {}\n",
  );
  await writeManifest(
    cwd,
    newManifest({
      scope: "@app",
      appName: "app",
      preset: "empty",
      ownership: OWNERSHIP_MODE.createOnce,
    }),
  );
  return cwd;
}

/** Re-points `node_modules/@anbase/errors` at the copy, as `bun install` does after eject. */
export function linkInstalledCopy(cwd: string): void {
  const link = join(cwd, `node_modules/${PKG}`);
  rmSync(link, { recursive: true, force: true });
  symlinkSync(relative(dirname(link), join(cwd, COPY_DIR)), link);
}

export interface Recorded {
  commands: string[][];
  runner: UpgradeExec;
}

/** Runs git and `bun pm pkg` for real; records `bun install`, `bun info`, `gh` and `git push` without running them. */
export function recordingRunner(
  answers: { latest?: string; gh?: string } = {},
): Recorded {
  const commands: string[][] = [];
  const runner: UpgradeExec = async (cmd, args, opts) => {
    commands.push([cmd, ...args]);
    const offline =
      cmd === "gh" ||
      (cmd === "git" && args[0] === "push") ||
      (cmd === "bun" && (args[0] === "install" || args[0] === "info"));
    if (!offline) return exec(cmd, args, opts);
    if (cmd === "gh")
      return {
        ...OK,
        stdout: `${answers.gh ?? "https://github.com/anbturki/anbase/pull/1"}\n`,
      };
    if (args[0] === "info")
      return { ...OK, stdout: `${answers.latest ?? LATEST}\n` };
    return OK;
  };
  return { commands, runner };
}

export function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "anbase-cli-eject-"));
}
